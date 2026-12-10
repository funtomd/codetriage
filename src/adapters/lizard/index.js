// own/lizard: the complexity adapter. It discovers a Python interpreter, hands every
// candidate to `python -m lizard --csv` as an explicit path, and fills `complexity`
// (cyclomatic, the sum of CCN), `logic_complexity` (cognitive, the sum of CogC),
// `max_cx_per_fn` (the highest CCN of one function) and `long_method` (functions whose
// NLOC is greater than 10). A lizard that does not report the cognitive column is not a
// failure: the run asks for it once, and when the answer is no it measures the other
// three fields and leaves `logic_complexity` null with one warning naming the version.
// `null` means unknown, never 0. Absent interpreter is `interpreter-missing`, an
// interpreter without the module is `binary-missing`, both `unavailable`.

import { SUPPORTED_LANGUAGES } from '../../core/files.js';
import { findPython, hasLizard } from '../../tools.js';

export const id = 'own/lizard';
export const provides = ['complexity', 'logic_complexity', 'max_cx_per_fn', 'long_method'];
export const requires = [];

const LONG_METHOD_NLOC = 10;

// Migrations are out of the complexity scope (owner decision, 09.12.2026): one-off
// migrations are expected to be cyclomatic, so they would dominate the complexity
// ranking with code nobody maintains. Their size, duplication and cycles are still
// measured. The exclusion is top-level only: `<top>/migrations/**`. Configurable
// exclusion is a later concern; this is a fixed default.
const COMPLEXITY_EXCLUDED_DIRS = new Set(['migrations', 'migration']);

function topSegment(file) {
  const slash = file.indexOf('/');
  return slash === -1 ? '' : file.slice(0, slash);
}

// lizard picks its reader from the file extension, so only these can be handed to it
// as they are. `.tsx/.jsx` go to the tsx reader, `.vue` to the Vue reader, and the
// TypeScript reader owns `.ts` alone — a `.mts`/`.cts` reaches no reader at all and is
// silently analysed by the C-like fallback, which does not even recognise an arrow
// function (`export const f = () => { if (x) … }` comes back as a function named `if`).
// Those two are copied to a temporary `.ts` name so the TypeScript reader reads them,
// and the report is mapped back.
const READABLE_AS_IS = new Set(['.ts', '.tsx', '.jsx', '.js', '.cjs', '.mjs', '.vue', '.py']);
const COPY_AS_TYPESCRIPT = new Set(['.mts', '.cts']);

export function supports(language) {
  return SUPPORTED_LANGUAGES.includes(language);
}

function extensionOf(file) {
  const dot = file.lastIndexOf('.');
  const slash = file.lastIndexOf('/');
  return dot <= slash ? '' : file.slice(dot).toLowerCase();
}

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function normalise(value, rootPosix) {
  let path = toPosix(value);
  if (rootPosix && path.startsWith(`${rootPosix}/`)) path = path.slice(rootPosix.length + 1);
  return path.replace(/^\.\//, '');
}

// Split one CSV line, honouring double-quoted fields that may contain commas.
function splitCsv(line) {
  const fields = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current);
  return fields;
}

// Every candidate travels as an explicit path, never as a directory: walking a directory
// makes lizard's own discovery drop files it should measure (a byte-identical twin by
// md5, anything matched by a `.gitignore` inside the walked directory), and a dropped
// file would keep the pre-filled zero this adapter must never invent. Explicit paths are
// also the only way a reader is picked per file rather than filtered by `-l`.
// One command line has a limit (32767 characters on Windows), so a long list is split
// into several lizard runs instead of failing to spawn.
const ARGUMENT_BUDGET = 30000;

function chunks(items) {
  const groups = [];
  let current = [];
  let length = 0;
  for (const item of items) {
    if (current.length > 0 && length + item.length > ARGUMENT_BUDGET) {
      groups.push(current);
      current = [];
      length = 0;
    }
    current.push(item);
    length += item.length + 1;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

const COGNITIVE_PROBE_SOURCE = 'export function probe(x: number): number {\n  if (x) {\n    return 1;\n  }\n  return 0;\n}\n';

function firstRow(csv) {
  for (const line of String(csv ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    return splitCsv(line);
  }
  return null;
}

// Does this lizard report the cognitive column? Asked once per run: an old lizard exits
// non-zero on `-Ecognitive`, an even older one keeps eleven columns. Either answer is a
// mode for this run, never a failure.
function cognitiveSupported(runtime, interpreter, root, probePath) {
  try {
    runtime.writeText(probePath, COGNITIVE_PROBE_SOURCE);
  } catch {
    return false;
  }
  const result = runtime.execFile(
    interpreter.file,
    [...interpreter.prefix, '-m', 'lizard', '-Ecognitive', '--csv', probePath],
    { cwd: root },
  );
  if (result.status !== 0) return false;
  const row = firstRow(result.stdout);
  return row !== null && row.length >= 12;
}

function lizardVersion(runtime, interpreter, root) {
  try {
    const result = runtime.execFile(interpreter.file, [...interpreter.prefix, '-m', 'lizard', '--version'], { cwd: root });
    const first = String(result.stdout || result.stderr || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    return first ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

// lizard CSV is headerless: NLOC,CCN,token,PARAM,length,location,file,function,longname,
// start,end and — only with `-Ecognitive` — CogC. Without the cognitive column this reads
// eleven fields and leaves `logic_complexity` alone, so it stays null.
function accumulate(csv, keyOf, values, cognitive) {
  const expected = cognitive ? 12 : 11;
  let rows = 0;
  let parsed = 0;
  for (const line of String(csv ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    rows += 1;
    const fields = splitCsv(line);
    if (fields.length < expected) continue;
    const nloc = Number(fields[0]);
    const ccn = Number(fields[1]);
    if (!Number.isFinite(nloc) || !Number.isFinite(ccn)) continue;
    // A row of our format that belongs to no candidate (an excluded migrations file, a file
    // the walk skipped) is still a row this adapter read.
    parsed += 1;
    const target = values[keyOf(fields[6])];
    if (!target) continue;
    target.complexity += ccn;
    if (cognitive) {
      const cog = Number(fields[11]);
      if (Number.isFinite(cog)) target.logic_complexity += cog;
    }
    target.max_cx_per_fn = Math.max(target.max_cx_per_fn, ccn);
    if (nloc > LONG_METHOD_NLOC) target.long_method += 1;
  }
  return { rows, parsed };
}

export async function run(context) {
  const { runtime, root } = context;
  const interpreter = findPython(runtime, root);
  // Two distinct failures, two codes from the contract: no interpreter at all, and an
  // interpreter that cannot import the module. Neither invents a reason of its own.
  if (!interpreter) {
    return {
      status: 'unavailable',
      reason: 'interpreter-missing',
      values: {},
      warnings: [`${id}: no Python interpreter found (python3, python, py -3), so complexity is not measured`],
    };
  }
  if (!hasLizard(runtime, interpreter, root)) {
    return {
      status: 'unavailable',
      reason: 'binary-missing',
      values: {},
      warnings: [`${id}: the lizard module is not installed for ${interpreter.file}, so complexity is not measured`],
    };
  }

  const tmp = runtime.mkdtemp('codetriage-lizard-');
  try {
    const cognitive = cognitiveSupported(runtime, interpreter, root, runtime.join(tmp, 'probe.ts'));

    // Every candidate handed to lizard is measured: a file with no functions is a
    // measured zero, never null. A copied `.mts`/`.cts` is the exception — an unmatched row
    // and a file without functions cannot be told apart afterwards, so a copy with no
    // matched row keeps no value at all. When the cognitive column is missing, that field
    // is null in every record instead of a zero that would claim a measurement.
    const values = {};
    const unmeasured = new Map();
    const targets = [];
    const alias = new Map(); // the posix path lizard will report -> our candidate path
    const copyByBase = new Map(); // basename of the copy -> our candidate path
    const matched = new Set();
    const empty = () => (cognitive
      ? { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 }
      : { complexity: 0, logic_complexity: null, max_cx_per_fn: 0, long_method: 0 });
    const skip = (extension) => unmeasured.set(extension || '(no extension)', (unmeasured.get(extension || '(no extension)') ?? 0) + 1);

    let index = 0;
    for (const file of context.files) {
      if (COMPLEXITY_EXCLUDED_DIRS.has(topSegment(file))) continue;
      const extension = extensionOf(file);
      if (READABLE_AS_IS.has(extension)) {
        values[file] = empty();
        targets.push(file);
        continue;
      }
      if (!COPY_AS_TYPESCRIPT.has(extension)) {
        skip(extension);
        continue;
      }
      // No reader owns this extension: give the TypeScript reader a `.ts` copy and map
      // the report back, or leave the file unmeasured. Never a C-like number.
      try {
        index += 1;
        const copy = runtime.join(tmp, `f${index}.ts`);
        runtime.writeText(copy, runtime.readText(runtime.join(root, file)));
        const posix = toPosix(copy);
        alias.set(posix, file);
        alias.set(posix.toLowerCase(), file);
        copyByBase.set(`f${index}.ts`, file);
        values[file] = empty();
        targets.push(copy);
      } catch {
        skip(extension);
      }
    }

    const rootPosix = toPosix(root).replace(/\/+$/, '');
    // The copy path comes back from lizard in whatever shape it echoes: exact, a different
    // case, a relative path, or under the temp directory. A real candidate always wins, so a
    // file of the repository that happens to be named like a copy (`src/f1.ts`) can never
    // receive a copy's numbers: the exact alias first (that is the copy), then the candidate
    // the reported path names, and only then the copy's unique basename.
    const keyOf = (reported) => {
      const posix = toPosix(reported);
      const direct = alias.get(posix) ?? alias.get(posix.toLowerCase());
      if (direct) {
        matched.add(direct);
        return direct;
      }
      const candidate = normalise(reported, rootPosix);
      if (candidate in values) return candidate;
      const base = posix.slice(posix.lastIndexOf('/') + 1).toLowerCase();
      const byBase = copyByBase.get(base);
      if (byBase) {
        matched.add(byBase);
        return byBase;
      }
      return candidate;
    };

    let rows = 0;
    let parsed = 0;
    for (const chunk of chunks(targets)) {
      const args = [...interpreter.prefix, '-m', 'lizard'];
      if (cognitive) args.push('-Ecognitive');
      args.push('--csv', ...chunk);
      const result = runtime.execFile(interpreter.file, args, { cwd: root });
      if (result.status !== 0) {
        // ENOENT means the interpreter vanished between the probe and now; that is the
        // same condition as finding none at the start, not a missing module.
        if (/ENOENT|cannot find the file|not recognized/i.test(result.stderr || '')) {
          return { status: 'unavailable', reason: 'interpreter-missing', values: {}, warnings: [`${id}: the Python interpreter disappeared during the run`] };
        }
        if (/No module named .?lizard/i.test(result.stderr || '')) {
          return { status: 'unavailable', reason: 'binary-missing', values: {}, warnings: [`${id}: the lizard module is not available`] };
        }
        return { status: 'failed', reason: 'exit-nonzero', values: {}, warnings: [`${id}: lizard exited with status ${result.status}`] };
      }
      const counted = accumulate(result.stdout, keyOf, values, cognitive);
      rows += counted.rows;
      parsed += counted.parsed;
    }

    // Rows were reported but none of them matched a candidate: the report is not the
    // format this adapter reads. An empty report is not such a case.
    if (rows > 0 && parsed === 0) {
      return {
        status: 'failed',
        reason: 'bad-output',
        values: {},
        warnings: [`${id}: the lizard report carried no row this adapter could read; the complexity fields stay null`],
      };
    }

    // A copy that produced no matched row keeps no value at all: an unmatched row and a
    // file with no function cannot be told apart after the fact, and null is the safe
    // answer where a zero would claim a measurement.
    const unmatched = [...copyByBase.values()].filter((file) => !matched.has(file));
    for (const file of unmatched) delete values[file];

    const warnings = [];
    if (!cognitive) {
      warnings.push(`${id}: lizard ${lizardVersion(runtime, interpreter, root)} does not report cognitive complexity (-Ecognitive); complexity, max_cx_per_fn and long_method are measured and logic_complexity stays null`);
    }
    if (unmatched.length > 0) {
      const subject = unmatched.length === 1 ? '1 copied file' : `${unmatched.length} copied files`;
      warnings.push(`${id}: ${subject} could not be matched back to a source path; those files stay null`);
    }
    if (unmeasured.size > 0) {
      const total = [...unmeasured.values()].reduce((sum, count) => sum + count, 0);
      const extensions = [...unmeasured.keys()].join(', ');
      const subject = total === 1 ? '1 file was' : `${total} files were`;
      warnings.push(`${id}: ${subject} not measured (no lizard reader for ${extensions}); complexity is unknown, never zero`);
    }

    return { status: 'ok', reason: null, values, warnings };
  } finally {
    try {
      runtime.remove(tmp);
    } catch {
      // a temp directory that will not remove is not worth failing the run over
    }
  }
}

const analyzer = { id, provides, requires, supports, run };

export default analyzer;

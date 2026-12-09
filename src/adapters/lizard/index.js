// own/lizard: the complexity adapter. It discovers a Python interpreter, hands every
// candidate to `python -m lizard -Ecognitive --csv` as an explicit path, and fills the
// four complexity fields — `complexity` cyclomatic, `logic_complexity` cognitive,
// `max_cx_per_fn` the highest cyclomatic count of one function. Absent interpreter is
// `unavailable` with reason `interpreter-missing`, an interpreter without the module is
// `unavailable` with `binary-missing`, and a CSV without the cognitive column is
// `failed` with `bad-output`: `null` means unknown, never 0. A file whose extension no
// lizard reader owns stays null with one warning.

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

// A CSV row that is there but carries fewer than twelve columns means the installed lizard
// does not report the cognitive value this adapter reads. An empty output is not such a
// case: a repo whose files hold no function legitimately prints nothing.
function hasTwelveColumns(csv) {
  for (const line of String(csv ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    return splitCsv(line).length >= 12;
  }
  return true;
}

// lizard CSV is headerless: NLOC,CCN,token,PARAM,length,location,file,function,longname,start,end,CogC
function accumulate(csv, keyOf, values) {
  for (const line of String(csv ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const fields = splitCsv(line);
    if (fields.length < 12) continue;
    const target = values[keyOf(fields[6])];
    if (!target) continue;
    const nloc = Number(fields[0]);
    const ccn = Number(fields[1]);
    const cog = Number(fields[11]);
    if (!Number.isFinite(nloc) || !Number.isFinite(ccn) || !Number.isFinite(cog)) continue;
    // The contract's meaning (metrics-v1): `complexity` is cyclomatic, `logic_complexity` is
    // cognitive, and `max_cx_per_fn` is the highest cyclomatic count of one function.
    target.complexity += ccn;
    target.logic_complexity += cog;
    target.max_cx_per_fn = Math.max(target.max_cx_per_fn, ccn);
    if (nloc > LONG_METHOD_NLOC) target.long_method += 1;
  }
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

  // Every candidate handed to lizard is measured: a file with no functions is a
  // measured zero, never null. A file no reader owns is not measured at all, which keeps
  // its four fields null instead of a 0 that would read as "measured, no complexity".
  const values = {};
  const unmeasured = new Map();
  const targets = [];
  const alias = new Map(); // the path lizard will report -> our candidate path
  const zero = () => ({ complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 });
  const skip = (extension) => unmeasured.set(extension || '(no extension)', (unmeasured.get(extension || '(no extension)') ?? 0) + 1);

  let tmp = null;
  try {
    let index = 0;
    for (const file of context.files) {
      if (COMPLEXITY_EXCLUDED_DIRS.has(topSegment(file))) continue;
      const extension = extensionOf(file);
      if (READABLE_AS_IS.has(extension)) {
        values[file] = zero();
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
        if (!tmp) tmp = runtime.mkdtemp('codetriage-lizard-');
        index += 1;
        const copy = runtime.join(tmp, `f${index}.ts`);
        runtime.writeText(copy, runtime.readText(runtime.join(root, file)));
        alias.set(toPosix(copy), file);
        values[file] = zero();
        targets.push(copy);
      } catch {
        skip(extension);
      }
    }

    const rootPosix = toPosix(root).replace(/\/+$/, '');
    const keyOf = (reported) => alias.get(toPosix(reported)) ?? normalise(reported, rootPosix);
    for (const chunk of chunks(targets)) {
      const result = runtime.execFile(
        interpreter.file,
        [...interpreter.prefix, '-m', 'lizard', '-Ecognitive', '--csv', ...chunk],
        { cwd: root },
      );
      if (result.status !== 0) {
        if (/No module named .?lizard|ENOENT|not recognized/i.test(result.stderr || '')) {
          return { status: 'unavailable', reason: 'binary-missing', values: {}, warnings: [`${id}: the lizard module is not available`] };
        }
        return { status: 'failed', reason: 'exit-nonzero', values: {}, warnings: [`${id}: lizard exited with status ${result.status}`] };
      }
      // A CSV that does not carry the twelve columns (an older lizard without the cognitive
      // column) is not the format this adapter reads: fail loudly rather than count zeros.
      if (!hasTwelveColumns(result.stdout)) {
        return {
          status: 'failed',
          reason: 'bad-output',
          values: {},
          warnings: [`${id}: lizard reported a CSV without the cognitive column; the four complexity fields stay null`],
        };
      }
      accumulate(result.stdout, keyOf, values);
    }
  } finally {
    if (tmp) {
      try {
        runtime.remove(tmp);
      } catch {
        // a temp directory that will not remove is not worth failing the run over
      }
    }
  }

  const warnings = [];
  if (unmeasured.size > 0) {
    const total = [...unmeasured.values()].reduce((sum, count) => sum + count, 0);
    const extensions = [...unmeasured.keys()].join(', ');
    const subject = total === 1 ? '1 file was' : `${total} files were`;
    warnings.push(`${id}: ${subject} not measured (no lizard reader for ${extensions}); complexity is unknown, never zero`);
  }

  return { status: 'ok', reason: null, values, warnings };
}

const analyzer = { id, provides, requires, supports, run };

export default analyzer;

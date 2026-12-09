// own/lizard: the complexity adapter. It discovers a Python interpreter, runs
// `python -m lizard -Ecognitive --csv` once per lizard language over the candidate
// source, and fills the four complexity fields. Absent interpreter or absent lizard is
// `unavailable` with reason `lizard-missing`, fields null, exit 0 — the same rule as
// every adapter. A file whose extension no lizard reader owns stays null with one
// warning: a measured 0 may only mean "parsed, and genuinely zero".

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

// Which lizard language reads a file, by extension. This is not the core's language
// map: lizard has one reader per language and the TypeScript reader does not read JSX,
// so .tsx/.jsx need the tsx reader (`-l tsx`), while .mts/.cts belong to no reader's
// extension map at all and are only parsed when named explicitly. Verified against
// lizard 1.26.1: `-l tsx <dir>` finds .tsx and .jsx, `-l typescript <dir>` finds only
// .ts, and `-l typescript x.mts x.cts` parses both.
const LIZARD_LANGUAGE_BY_EXTENSION = Object.freeze({
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'tsx',
  '.jsx': 'tsx',
  '.js': 'javascript',
  '.cjs': 'javascript',
  '.mjs': 'javascript',
  '.vue': 'vue',
  '.py': 'python',
});

// The extensions each lizard reader discovers by itself while walking a directory.
// Anything else has to travel as an explicit path argument.
const DISCOVERED_BY_LANGUAGE = Object.freeze({
  typescript: new Set(['.ts']),
  tsx: new Set(['.tsx', '.jsx']),
  javascript: new Set(['.js', '.cjs', '.mjs']),
  vue: new Set(['.vue']),
  python: new Set(['.py']),
});

const SUPPORTED_LANGUAGES = Object.freeze(['typescript', 'javascript', 'vue', 'python']);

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

function topTargets(files) {
  const targets = new Set();
  for (const file of files) {
    const slash = file.indexOf('/');
    targets.add(slash === -1 ? file : file.slice(0, slash));
  }
  return [...targets];
}

// One command line has a limit (8191 characters on Windows), so a long list of explicit
// paths is split into several lizard runs instead of failing to spawn.
const ARGUMENT_BUDGET = 4000;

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

// lizard CSV is headerless: NLOC,CCN,token,PARAM,length,location,file,function,longname,start,end,CogC
function accumulate(csv, rootPosix, values) {
  for (const line of String(csv ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const fields = splitCsv(line);
    if (fields.length < 12) continue;
    const target = values[normalise(fields[6], rootPosix)];
    if (!target) continue;
    const nloc = Number(fields[0]);
    const ccn = Number(fields[1]);
    const cog = Number(fields[11]);
    if (!Number.isFinite(nloc) || !Number.isFinite(ccn) || !Number.isFinite(cog)) continue;
    target.complexity += cog;
    target.logic_complexity += ccn;
    target.max_cx_per_fn = Math.max(target.max_cx_per_fn, cog);
    if (nloc > LONG_METHOD_NLOC) target.long_method += 1;
  }
}

export async function run(context) {
  const { runtime, root } = context;
  const interpreter = findPython(runtime, root);
  if (!interpreter || !hasLizard(runtime, interpreter, root)) {
    return {
      status: 'unavailable',
      reason: 'lizard-missing',
      values: {},
      warnings: [`${id}: ${interpreter ? 'lizard is not installed' : 'Python 3 / lizard is not available'}`],
    };
  }

  // Group the candidates by the lizard language that can read them; a file no reader
  // owns is not measured at all, which keeps its four fields null instead of a 0 that
  // would read as "measured, no complexity".
  const byLanguage = new Map();
  const unmeasured = new Map();
  for (const file of context.files) {
    if (COMPLEXITY_EXCLUDED_DIRS.has(topSegment(file))) continue;
    const extension = extensionOf(file);
    const language = LIZARD_LANGUAGE_BY_EXTENSION[extension];
    if (!language) {
      unmeasured.set(extension || '(no extension)', (unmeasured.get(extension || '(no extension)') ?? 0) + 1);
      continue;
    }
    if (!byLanguage.has(language)) byLanguage.set(language, []);
    byLanguage.get(language).push(file);
  }

  // Every candidate handed to lizard is measured: a file with no functions is a
  // measured zero, never null.
  const values = {};
  for (const files of byLanguage.values()) {
    for (const file of files) values[file] = { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 };
  }

  const rootPosix = toPosix(root).replace(/\/+$/, '');
  for (const [language, files] of byLanguage) {
    const discovered = files.filter((file) => DISCOVERED_BY_LANGUAGE[language].has(extensionOf(file)));
    const explicit = files.filter((file) => !DISCOVERED_BY_LANGUAGE[language].has(extensionOf(file)));
    // Directories for the extensions the reader discovers itself, explicit paths for the
    // ones it does not (.mts/.cts), so nothing is silently skipped.
    const targets = [...topTargets(discovered), ...explicit];
    for (const chunk of chunks(targets)) {
      const result = runtime.execFile(
        interpreter.file,
        [...interpreter.prefix, '-m', 'lizard', '-Ecognitive', '--csv', '-l', language, ...chunk],
        { cwd: root },
      );
      if (result.status !== 0) {
        if (/No module named .?lizard|ENOENT|not recognized/i.test(result.stderr || '')) {
          return { status: 'unavailable', reason: 'lizard-missing', values: {}, warnings: [`${id}: lizard is not available`] };
        }
        return { status: 'failed', reason: 'exit-nonzero', values: {}, warnings: [`${id}: lizard exited with status ${result.status}`] };
      }
      accumulate(result.stdout, rootPosix, values);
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

// own/lizard: the complexity adapter. It discovers a Python interpreter, runs
// `python -m lizard -Ecognitive --csv` once per language over the candidate source,
// and fills the four complexity fields. Absent interpreter or absent lizard is
// `unavailable` with reason `lizard-missing`, fields null, exit 0 — the same rule as
// every adapter.

import { findPython, hasLizard } from '../../tools.js';

export const id = 'own/lizard';
export const provides = ['complexity', 'logic_complexity', 'max_cx_per_fn', 'long_method'];
export const requires = [];

const LONG_METHOD_NLOC = 10;

// Migrations are out of the complexity scope (owner decision, 09.12.2026): one-off
// migrations are expected to be cyclomatic, so they would dominate the complexity
// ranking with code nobody maintains. Their size, duplication and cycles are still
// measured. Configurable exclusion is a later concern; this is a fixed default.
const COMPLEXITY_EXCLUDED_DIRS = new Set(['migrations', 'migration']);

function topSegment(file) {
  const slash = file.indexOf('/');
  return slash === -1 ? '' : file.slice(0, slash);
}

// The language as lizard names it on `-l`. JavaScript covers .js/.jsx/.mjs/.cjs in
// lizard's own extension map; Vue has its own reader that measures the script block.
const LIZARD_LANGUAGE = Object.freeze({
  typescript: 'typescript',
  javascript: 'javascript',
  vue: 'vue',
  python: 'python',
});

export function supports(language) {
  return Object.hasOwn(LIZARD_LANGUAGE, language);
}

function languageOf(file) {
  if (file.endsWith('.py')) return 'python';
  if (/\.(ts|tsx|mts|cts)$/.test(file)) return 'typescript';
  if (/\.(js|jsx|mjs|cjs)$/.test(file)) return 'javascript';
  if (file.endsWith('.vue')) return 'vue';
  return null;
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

  const byLanguage = { typescript: [], javascript: [], vue: [], python: [] };
  for (const file of context.files) {
    if (COMPLEXITY_EXCLUDED_DIRS.has(topSegment(file))) continue;
    const language = context.languages?.get?.(file) ?? languageOf(file);
    if (language && byLanguage[language]) byLanguage[language].push(file);
  }

  // Every candidate of a supported language is measured: a file with no functions is
  // a measured zero, never null.
  const values = {};
  for (const files of Object.values(byLanguage)) {
    for (const file of files) values[file] = { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 };
  }

  const rootPosix = toPosix(root).replace(/\/+$/, '');
  for (const [language, files] of Object.entries(byLanguage)) {
    if (files.length === 0) continue;
    const result = runtime.execFile(
      interpreter.file,
      [...interpreter.prefix, '-m', 'lizard', '-Ecognitive', '--csv', '-l', language, ...topTargets(files)],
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

  return { status: 'ok', reason: null, values, warnings: [] };
}

const analyzer = { id, provides, requires, supports, run };

export default analyzer;

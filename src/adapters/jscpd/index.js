// jscpd: the duplication adapter. It runs the analyzer into a temporary report
// directory, reads the clone pairs and turns every pair into a duplicated-line
// count per file by taking the union of the ranges, so two clones over the same
// lines count once. The source text the report carries is dropped; paths arrive
// with the host separator and are normalised, and the report is normalised to a
// count so its own worker-order never reaches an artifact. The analyzer is one of
// our own dependencies, so its binary is looked for in our package first. Its two clone
// thresholds are the configuration's own entry, passed as flags when present.

import { fileURLToPath } from 'node:url';

import { findInNodeModules } from '../../tools.js';

export const id = 'jscpd';
export const provides = ['dup_lines'];

export function supports(language) {
  return language === 'typescript' || language === 'javascript' || language === 'vue' || language === 'python';
}

const PACKAGE_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function normalise(value, rootPosix) {
  let path = toPosix(value);
  if (rootPosix && path.startsWith(`${rootPosix}/`)) path = path.slice(rootPosix.length + 1);
  return path.replace(/^\.\//, '');
}

// jscpd 5.x reports each endpoint as an object { name, start, end }; older reports
// carry firstFile/secondFile plus firstStart/firstEnd scalars. Accept both.
function endpoint(file, start, end) {
  if (file && typeof file === 'object') return { path: file.name, start: file.start, end: file.end };
  return { path: file, start, end };
}

// The number of distinct integer lines covered by a set of inclusive ranges.
function unionLength(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let total = 0;
  let current = null;
  for (const [start, end] of sorted) {
    if (current === null) {
      current = [start, end];
    } else if (start <= current[1] + 1) {
      current[1] = Math.max(current[1], end);
    } else {
      total += current[1] - current[0] + 1;
      current = [start, end];
    }
  }
  if (current !== null) total += current[1] - current[0] + 1;
  return total;
}

export async function run(context) {
  const { runtime, root } = context;
  const windows = runtime.sep === '\\';
  const binName = windows ? 'jscpd.cmd' : 'jscpd';
  const binary = findInNodeModules(runtime, [PACKAGE_ROOT, root], ['.bin', binName]) ?? binName;

  const tmp = runtime.mkdtemp('codetriage-jscpd-');
  const reportPath = runtime.join(tmp, 'jscpd-report.json');
  // The clone thresholds are the configuration's own entry; when one is absent its flag
  // is not passed at all, so the analyzer's default stands and the run is unchanged.
  const own = context.options?.analyzers?.jscpd ?? {};
  const args = ['--reporters', 'json', '--output', tmp, '--silent'];
  if (Number.isInteger(own.minTokens)) args.push('--min-tokens', String(own.minTokens));
  if (Number.isInteger(own.minLines)) args.push('--min-lines', String(own.minLines));
  args.push(root);
  try {
    const result = runtime.execFile(binary, args, { cwd: root });
    if (result.status !== 0) {
      if (/ENOENT|not found|not recognized|cannot find/i.test(result.stderr || '')) {
        return { status: 'unavailable', reason: 'binary-missing', values: {}, warnings: [`${id}: the analyzer binary is not installed`] };
      }
      return { status: 'failed', reason: 'exit-nonzero', values: {}, warnings: [`${id}: exited with status ${result.status}`] };
    }

    let text;
    try {
      text = runtime.readText(reportPath);
    } catch {
      return { status: 'degraded', reason: 'no-modules', values: {}, warnings: [`${id}: the report was absent`] };
    }

    let report;
    try {
      report = JSON.parse(text);
    } catch {
      return { status: 'failed', reason: 'bad-output', values: {}, warnings: [`${id}: the report did not parse`] };
    }

    const duplicates = Array.isArray(report?.duplicates) ? report.duplicates : [];
    const candidates = new Set(context.files);
    const rootPosix = toPosix(root).replace(/\/+$/, '');
    const ranges = new Map();

    const addRange = (file, start, end) => {
      if (!candidates.has(file)) return;
      if (!Number.isInteger(start) || !Number.isInteger(end)) return;
      if (!ranges.has(file)) ranges.set(file, []);
      ranges.get(file).push([Math.min(start, end), Math.max(start, end)]);
    };

    for (const duplicate of duplicates) {
      const a = endpoint(duplicate.firstFile, duplicate.firstStart, duplicate.firstEnd);
      const b = endpoint(duplicate.secondFile, duplicate.secondStart, duplicate.secondEnd);
      addRange(normalise(a.path, rootPosix), a.start, a.end);
      addRange(normalise(b.path, rootPosix), b.start, b.end);
    }

    // The analyzer ran, so every candidate file is measured: 0 duplicated lines is
    // a fact, not a missing value.
    const values = {};
    for (const file of context.files) {
      const list = ranges.get(file);
      values[file] = { dup_lines: list ? unionLength(list) : 0 };
    }

    // The clone pairs travel in the result too, so the page and the duplicates tool
    // can show the ranges. Both endpoints must be candidate files; source text is
    // never copied.
    const clones = [];
    for (const duplicate of duplicates) {
      const a = endpoint(duplicate.firstFile, duplicate.firstStart, duplicate.firstEnd);
      const b = endpoint(duplicate.secondFile, duplicate.secondStart, duplicate.secondEnd);
      const first = normalise(a.path, rootPosix);
      const second = normalise(b.path, rootPosix);
      if (!candidates.has(first) || !candidates.has(second)) continue;
      if (![a.start, a.end, b.start, b.end].every(Number.isInteger)) continue;
      clones.push({
        a: { path: first, start: Math.min(a.start, a.end), end: Math.max(a.start, a.end) },
        b: { path: second, start: Math.min(b.start, b.end), end: Math.max(b.start, b.end) },
        lines: Math.abs(a.end - a.start) + 1,
        tokens: Number.isInteger(duplicate.tokens) ? duplicate.tokens : 0,
      });
    }
    clones.sort((x, y) => (x.a.path < y.a.path ? -1 : x.a.path > y.a.path ? 1 : 0) || (x.a.start - y.a.start) || (x.b.path < y.b.path ? -1 : x.b.path > y.b.path ? 1 : 0) || (x.b.start - y.b.start));
    return { status: 'ok', reason: null, values, clones, warnings: [] };
  } finally {
    try {
      runtime.remove(tmp);
    } catch {
      // a temp directory that will not remove is not worth failing the run over
    }
  }
}

const analyzer = { id, provides, supports, run };

export default analyzer;

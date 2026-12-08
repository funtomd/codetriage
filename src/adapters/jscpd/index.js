// jscpd: the duplication adapter. It runs the analyzer into a temporary report
// directory, reads the clone pairs and turns every pair into a duplicated-line
// count per file by taking the union of the ranges, so two clones over the same
// lines count once. The source text the report carries is dropped; paths arrive
// with the host separator and are normalised, and the report is normalised to a
// count so its own worker-order never reaches an artifact.

export const id = 'jscpd';
export const provides = ['dup_lines'];

export function supports(language) {
  return language === 'typescript' || language === 'javascript' || language === 'vue' || language === 'python';
}

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function normalise(value, rootPosix) {
  let path = toPosix(value);
  if (rootPosix && path.startsWith(`${rootPosix}/`)) path = path.slice(rootPosix.length + 1);
  return path.replace(/^\.\//, '');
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
  const localBin = runtime.join(root, 'node_modules', '.bin', windows ? 'jscpd.cmd' : 'jscpd');
  const binary = runtime.exists(localBin) ? localBin : 'jscpd';

  const tmp = runtime.mkdtemp('codetriage-jscpd-');
  const reportPath = runtime.join(tmp, 'jscpd-report.json');
  try {
    const result = runtime.execFile(binary, ['--reporters', 'json', '--output', tmp, '--silent', root], { cwd: root });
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
      addRange(normalise(duplicate.firstFile, rootPosix), duplicate.firstStart, duplicate.firstEnd);
      addRange(normalise(duplicate.secondFile, rootPosix), duplicate.secondStart, duplicate.secondEnd);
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
      const first = normalise(duplicate.firstFile, rootPosix);
      const second = normalise(duplicate.secondFile, rootPosix);
      if (!candidates.has(first) || !candidates.has(second)) continue;
      if (![duplicate.firstStart, duplicate.firstEnd, duplicate.secondStart, duplicate.secondEnd].every(Number.isInteger)) continue;
      clones.push({
        a: { path: first, start: Math.min(duplicate.firstStart, duplicate.firstEnd), end: Math.max(duplicate.firstStart, duplicate.firstEnd) },
        b: { path: second, start: Math.min(duplicate.secondStart, duplicate.secondEnd), end: Math.max(duplicate.secondStart, duplicate.secondEnd) },
        lines: Math.abs(duplicate.firstEnd - duplicate.firstStart) + 1,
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

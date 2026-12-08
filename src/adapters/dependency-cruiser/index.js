// dependency-cruiser: the TypeScript/JavaScript/Vue graph producer. It resolves
// the analyzer binary from the target repository and then from the executable
// path, runs it into a temporary report file, and returns the edges between
// candidate files. A missing binary, a non-zero exit and a report that cruised no
// module are three distinct results, and the last one is degraded, not clean.

export const id = 'dependency-cruiser';
export const provides = [];
export const requires = [];

export function supports(language) {
  return language === 'typescript' || language === 'javascript' || language === 'vue';
}

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function normalise(value, rootPosix) {
  let path = toPosix(value);
  if (rootPosix && path.startsWith(`${rootPosix}/`)) path = path.slice(rootPosix.length + 1);
  return path.replace(/^\.\//, '');
}

function edgesOf(modules, candidates, rootPosix) {
  const seen = new Set();
  const edges = [];
  for (const module of modules) {
    const from = normalise(module.source, rootPosix);
    if (!candidates.has(from)) continue;
    for (const dependency of Array.isArray(module.dependencies) ? module.dependencies : []) {
      if (dependency.couldNotResolve || !dependency.resolved) continue;
      const to = normalise(dependency.resolved, rootPosix);
      if (!candidates.has(to)) continue;
      const key = `${from}\u0000${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([from, to]);
    }
  }
  edges.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return edges;
}

export async function run(context) {
  const { runtime, root } = context;
  const windows = runtime.sep === '\\';
  const localBin = runtime.join(root, 'node_modules', '.bin', windows ? 'depcruise.cmd' : 'depcruise');
  const binary = runtime.exists(localBin) ? localBin : windows ? 'depcruise.cmd' : 'depcruise';

  const tmp = runtime.mkdtemp('codetriage-depcruise-');
  const reportPath = runtime.join(tmp, 'report.json');
  try {
    const result = runtime.execFile(
      binary,
      ['--output-type', 'json', '--output-to', reportPath, '--no-progress', '--no-config', root],
      { cwd: root },
    );
    if (result.status !== 0) {
      if (/ENOENT|not found|not recognized|cannot find/i.test(result.stderr || '')) {
        return { status: 'unavailable', reason: 'binary-missing', edges: [], warnings: [`${id}: the analyzer binary is not installed`] };
      }
      return { status: 'failed', reason: 'exit-nonzero', edges: [], warnings: [`${id}: exited with status ${result.status}`] };
    }

    let report;
    try {
      report = JSON.parse(runtime.readText(reportPath));
    } catch {
      return { status: 'failed', reason: 'bad-output', edges: [], warnings: [`${id}: the report did not parse`] };
    }

    const modules = Array.isArray(report?.modules) ? report.modules : [];
    if (modules.length === 0) {
      return { status: 'degraded', reason: 'no-modules', edges: [], warnings: [`${id}: the analyzer cruised no module`] };
    }

    const candidates = new Set(context.files);
    const rootPosix = toPosix(root).replace(/\/+$/, '');
    return { status: 'ok', reason: null, edges: edgesOf(modules, candidates, rootPosix), warnings: [] };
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

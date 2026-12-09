// dependency-cruiser: the TypeScript/JavaScript/Vue graph producer. The analyzer is
// one of our own dependencies, so the binary is looked for in our package's
// node_modules/.bin first, then in the target and finally on the executable path;
// the transpiler is looked for in the same places (depcruise resolves `typescript`
// and `@vue/compiler-sfc` from its own install location, so a missing transpiler
// cruises zero modules and exits 0, and a missing Vue compiler gives every .vue
// module zero dependencies). It passes the target's tsconfig so path aliases
// resolve, does not descend into node_modules, and returns the edges between
// candidate files.

import { fileURLToPath } from 'node:url';

import { findInNodeModules, nodeModulesPaths } from '../../tools.js';

export const id = 'dependency-cruiser';
export const provides = [];
export const requires = [];

export function supports(language) {
  return language === 'typescript' || language === 'javascript' || language === 'vue';
}

// This package's own directory. It is a starting point for the upward walk only:
// npm hoists our dependencies into a node_modules above it, so nothing may assume
// `<package>/node_modules` exists.
const PACKAGE_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function normalise(value, rootPosix) {
  let path = toPosix(value);
  if (rootPosix && path.startsWith(`${rootPosix}/`)) path = path.slice(rootPosix.length + 1);
  return path.replace(/^\.\//, '');
}

// The full path of the binary, resolving a bare name through the platform's
// locator so its node_modules (and thus the transpiler beside it) is knowable.
function resolveBinaryPath(runtime, binary, windows) {
  if (/[\\/]/.test(binary)) return binary;
  const where = runtime.execFile(windows ? 'where' : 'which', [binary]);
  if (where.status === 0) {
    const first = String(where.stdout || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)[0];
    if (first) return first;
  }
  return null;
}

// depcruise parses TypeScript only when `typescript` is resolvable from where it is
// installed, and .vue only when `@vue/compiler-sfc` is. Both are looked for along the
// same upward chain npm hoists them into: from depcruise's own directory (exactly
// where node would resolve from), then from our package, then from the target.
function transpilerPlaces(runtime, root, binary, windows, segments) {
  const starts = [];
  const full = resolveBinaryPath(runtime, binary, windows);
  if (full) starts.push(runtime.dirname(runtime.dirname(full)));
  starts.push(PACKAGE_ROOT, root);
  const seen = new Set();
  const places = [];
  for (const start of starts) {
    for (const place of nodeModulesPaths(runtime, start, segments)) {
      if (seen.has(place)) continue;
      seen.add(place);
      places.push(place);
    }
  }
  return places;
}

function typescriptAvailable(runtime, root, binary, windows) {
  const places = transpilerPlaces(runtime, root, binary, windows, ['typescript', 'package.json']);
  if (places.some((place) => runtime.exists(place))) return true;
  // Last resort for an exotic layout (a linked or pnpm-nested install): let node
  // resolve it — from our own package, never from the scanned repository.
  const probe = runtime.execFile('node', ['-e', "try{require.resolve('typescript')}catch(e){process.exit(3)}"], { cwd: PACKAGE_ROOT });
  return probe.status === 0;
}

function vueCompilerAvailable(runtime, root, binary, windows) {
  const places = transpilerPlaces(runtime, root, binary, windows, ['@vue', 'compiler-sfc', 'package.json']);
  return places.some((place) => runtime.exists(place));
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
  const binName = windows ? 'depcruise.cmd' : 'depcruise';
  const starts = [PACKAGE_ROOT, root];
  const binary = findInNodeModules(runtime, starts, ['.bin', binName]) ?? binName;

  const tsconfig = ['tsconfig.json', 'jsconfig.json']
    .map((name) => runtime.join(root, name))
    .find((candidate) => runtime.exists(candidate));
  const hasTsConfig = Boolean(tsconfig);
  // .mts/.cts are TypeScript too: an .mts-only tree must not skip the transpiler guard.
  const hasTypeScript = context.files.some((file) => /\.(ts|tsx|mts|cts)$/.test(file));

  // Cruise only the candidate source: depcruise does not recurse a bare directory
  // argument with --no-config (it returns zero modules), so pass one glob per
  // (top-level directory, extension) actually present, plus any root-level file.
  // This also keeps huge data directories out of the walk.
  const targets = new Set();
  for (const file of context.files) {
    const slash = file.indexOf('/');
    const dot = file.lastIndexOf('.');
    const extension = dot === -1 ? '' : file.slice(dot);
    if (slash === -1) {
      targets.add(file);
    } else {
      targets.add(`${file.slice(0, slash)}/**/*${extension}`);
    }
  }
  if (targets.size === 0) {
    return { status: 'ok', reason: null, edges: [], warnings: [] };
  }

  // Refuse before running when the transpiler is missing: depcruise would otherwise
  // cruise zero modules and exit 0, and "few cycles" would never be seen.
  if (hasTypeScript && !typescriptAvailable(runtime, root, binary, windows)) {
    return {
      status: 'unavailable',
      reason: 'typescript-missing',
      edges: [],
      warnings: [`${id}: the TypeScript transpiler is not resolvable; the graph would be empty`],
    };
  }

  // A missing Vue compiler is not fatal, but it silently costs every .vue edge, so it
  // is named rather than left to look like "no cycles in Vue".
  const hasVue = context.files.some((file) => file.endsWith('.vue'));
  const vueMissing = hasVue && !vueCompilerAvailable(runtime, root, binary, windows);

  const tmp = runtime.mkdtemp('codetriage-depcruise-');
  const reportPath = runtime.join(tmp, 'report.json');
  const args = ['--output-type', 'json', '--output-to', reportPath, '--no-progress', '--no-config', '--do-not-follow', '^node_modules'];
  if (hasTsConfig) args.push('--ts-config', tsconfig);
  args.push(...targets);

  try {
    const result = runtime.execFile(binary, args, { cwd: root });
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

    let unresolved = 0;
    let relative = 0;
    for (const module of modules) {
      for (const dependency of Array.isArray(module.dependencies) ? module.dependencies : []) {
        if (!dependency.couldNotResolve) continue;
        unresolved += 1;
        if (/^[./]/.test(String(dependency.module ?? ''))) relative += 1;
      }
    }

    const candidates = new Set(context.files);
    const rootPosix = toPosix(root).replace(/\/+$/, '');
    // The breakdown separates a real hole (a relative import that did not resolve)
    // from a target whose own dependencies are not installed.
    const warnings = [];
    if (unresolved > 0) {
      warnings.push(`${id}: ${unresolved} import edges did not resolve (${relative} relative, ${unresolved - relative} to packages not installed in the target)`);
    }
    if (vueMissing) {
      warnings.push(`${id}: @vue/compiler-sfc is not resolvable; .vue files have no dependencies and no Vue cycle can be seen`);
    }
    return { status: 'ok', reason: null, edges: edgesOf(modules, candidates, rootPosix), warnings };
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

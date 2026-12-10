// The TypeScript transpiler states and the graph outcomes (defect: a scratch
// depcruise install without `typescript` cruised zero modules and exited 0). Driven
// by a path-aware hand-written runtime so each state is exact.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import analyzer from '../../src/adapters/dependency-cruiser/index.js';

const ROOT = 'C:/repo';
const TSCONFIG = 'C:/repo/tsconfig.json';
const TS_PKG = 'C:/repo/node_modules/typescript/package.json';
const DM = 'C:/scratch/node_modules/.bin/depcruise.cmd';
const SCRATCH_TS = 'C:/scratch/node_modules/typescript/package.json';

function fakeRuntime({ exists = [], where = null, nodeProbe = 3, depcruise = { status: 0, stdout: '', stderr: '' }, report = '{"modules":[]}' } = {}) {
  const norm = (p) => String(p).replace(/\\/g, '/');
  const calls = [];
  return {
    sep: '\\',
    join: path.join,
    dirname: (p) => path.dirname(p),
    resolve: (p) => path.resolve(p),
    exists: (p) => exists.some((entry) => norm(p) === norm(entry)),
    mkdtemp: () => 'TMP',
    readText: () => report,
    remove: () => {},
    calls,
    execFile(file) {
      calls.push(file);
      if (file === 'where' || file === 'which') return where ? { status: 0, stdout: where, stderr: '' } : { status: 1, stdout: '', stderr: '' };
      if (file === 'node') return { status: nodeProbe, stdout: '', stderr: '' };
      return depcruise;
    },
  };
}

function context(runtime, files) {
  return { root: ROOT, files, languages: new Map(), options: {}, inputs: {}, runtime };
}

test('it carries the Analyzer shape and supports TS/JS/Vue only', () => {
  assert.equal(analyzer.id, 'dependency-cruiser');
  assert.deepEqual(analyzer.provides, []);
  assert.equal(analyzer.supports('typescript'), true);
  assert.equal(analyzer.supports('python'), false);
});

test('transpiler present: edges resolve and unresolved edges are reported', async () => {
  const report = JSON.stringify({
    modules: [
      { source: 'src/a.ts', dependencies: [{ resolved: 'src/b.ts', couldNotResolve: false }] },
      { source: 'src/b.ts', dependencies: [{ module: '../c', couldNotResolve: true }] },
    ],
  });
  const runtime = fakeRuntime({ exists: [TSCONFIG, TS_PKG], report });
  const result = await analyzer.run(context(runtime, ['src/a.ts', 'src/b.ts']));
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.edges, [['src/a.ts', 'src/b.ts']]);
  assert.ok(result.warnings.some((w) => /1 import edges did not resolve/.test(w)), 'unresolved count reported');
});

test('transpiler missing (repo has TS): unavailable typescript-missing, depcruise is not run', async () => {
  const runtime = fakeRuntime({ exists: [TSCONFIG], where: null, nodeProbe: 3 });
  const result = await analyzer.run(context(runtime, ['src/a.ts']));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'typescript-missing');
  assert.ok(!runtime.calls.includes('depcruise.cmd'), 'depcruise never ran');
});

test('the binary and the transpiler are found in a hoisted or a nested node_modules', async () => {
  const ownRoot = fileURLToPath(new URL('../../', import.meta.url));
  const report = JSON.stringify({ modules: [{ source: 'src/a.ts', dependencies: [{ resolved: 'src/b.ts', couldNotResolve: false }] }] });
  const layouts = {
    // npm hoists: our dependencies sit one or two levels above the package directory
    hoisted: path.resolve(ownRoot, '..'),
    'hoisted further': path.resolve(ownRoot, '..', '..'),
    // a linked or pnpm-nested install keeps them inside the package
    nested: ownRoot,
  };
  for (const [label, base] of Object.entries(layouts)) {
    const bin = path.join(base, 'node_modules', '.bin', 'depcruise.cmd');
    const ts = path.join(base, 'node_modules', 'typescript', 'package.json');
    const runtime = fakeRuntime({ exists: [TSCONFIG, bin, ts], where: null, nodeProbe: 3, report });
    const result = await analyzer.run(context(runtime, ['src/a.ts', 'src/b.ts']));
    assert.equal(result.status, 'ok', `${label}: ${JSON.stringify(result.warnings)}`);
    assert.ok(runtime.calls.includes(bin), `${label}: the resolved binary was run`);
    assert.deepEqual(result.edges, [['src/a.ts', 'src/b.ts']], label);
    assert.ok(!runtime.calls.some((call) => call.startsWith('depcruise.cmd')), `${label}: the bare name (PATH) is not used`);
  }
});

test('a hoisted install resolves the transpiler two levels up, without PATH (B4)', async () => {
  const ownRoot = fileURLToPath(new URL('../../', import.meta.url));
  const bin = path.join(path.resolve(ownRoot, '..'), 'node_modules', '.bin', 'depcruise.cmd');
  const ts = path.join(path.resolve(ownRoot, '..', '..'), 'node_modules', 'typescript', 'package.json');
  const report = JSON.stringify({ modules: [{ source: 'src/a.ts', dependencies: [{ resolved: 'src/b.ts', couldNotResolve: false }] }] });
  const runtime = fakeRuntime({ exists: [TSCONFIG, bin, ts], where: null, nodeProbe: 3, report });
  const result = await analyzer.run(context(runtime, ['src/a.ts', 'src/b.ts']));
  assert.equal(result.status, 'ok', JSON.stringify(result.warnings));
});

test('a Vue target without @vue/compiler-sfc is warned, not silently cycle-free', async () => {
  const ownRoot = fileURLToPath(new URL('../../', import.meta.url));
  const bin = path.join(ownRoot, 'node_modules', '.bin', 'depcruise.cmd');
  const ts = path.join(ownRoot, 'node_modules', 'typescript', 'package.json');
  const report = JSON.stringify({ modules: [{ source: 'src/A.vue', dependencies: [] }] });
  const runtime = fakeRuntime({ exists: [TSCONFIG, bin, ts], where: null, nodeProbe: 3, report });
  const result = await analyzer.run(context(runtime, ['src/A.vue']));
  assert.ok(result.warnings.some((warning) => /@vue\/compiler-sfc/.test(warning)), JSON.stringify(result.warnings));
});

test('transpiler present beside the binary when the target lacks it', async () => {
  const report = JSON.stringify({ modules: [{ source: 'src/a.ts', dependencies: [{ resolved: 'src/b.ts', couldNotResolve: false }] }] });
  const runtime = fakeRuntime({ exists: [TSCONFIG, SCRATCH_TS], where: DM, nodeProbe: 3, report });
  const result = await analyzer.run(context(runtime, ['src/a.ts', 'src/b.ts']));
  assert.equal(result.status, 'ok', JSON.stringify(result.warnings));
});

test('no tsconfig and only JS: the run still produces a graph', async () => {
  const report = JSON.stringify({ modules: [{ source: 'src/a.js', dependencies: [{ resolved: 'src/b.js', couldNotResolve: false }] }] });
  const runtime = fakeRuntime({ exists: [], report });
  const result = await analyzer.run(context(runtime, ['src/a.js', 'src/b.js']));
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.edges, [['src/a.js', 'src/b.js']]);
});

test('a missing binary is unavailable with reason binary-missing', async () => {
  const runtime = fakeRuntime({ exists: [], depcruise: { status: 1, stdout: '', stderr: 'spawnSync depcruise.cmd ENOENT' } });
  const result = await analyzer.run(context(runtime, ['src/a.js']));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'binary-missing');
});

test('a non-zero exit is failed with reason exit-nonzero', async () => {
  const runtime = fakeRuntime({ exists: [], depcruise: { status: 3, stdout: '', stderr: 'boom' } });
  const result = await analyzer.run(context(runtime, ['src/a.js']));
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'exit-nonzero');
});

test('a report that cruised no module is degraded, not clean', async () => {
  const runtime = fakeRuntime({ exists: [], report: '{"modules":[]}' });
  const result = await analyzer.run(context(runtime, ['src/a.js']));
  assert.equal(result.status, 'degraded');
  assert.equal(result.reason, 'no-modules');
});

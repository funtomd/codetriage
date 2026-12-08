// Requirement 4.1 (an absent or failing analyzer is a recorded status, never a
// throw) and 3.2 (the edges are normalised and sorted for determinism). The
// adapter is driven through a hand-written runtime so each outcome is exact:
// success, a missing binary, a non-zero exit, an empty report and bad output.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import analyzer from '../../src/adapters/dependency-cruiser/index.js';

const root = fileURLToPath(new URL('../fixtures/ts-graph', import.meta.url));
const files = ['src/a.js', 'src/b.js', 'src/c.js'];

function fakeRuntime({ binary = true, exec = { status: 0, stdout: '', stderr: '' }, report = '{"modules":[]}' } = {}) {
  return {
    sep: '\\',
    join: (...parts) => path.join(...parts),
    exists: () => binary,
    mkdtemp: () => 'TMP',
    execFile: () => exec,
    readText: () => report,
    remove: () => {},
  };
}

function context(runtime) {
  return { root, files, languages: new Map(), options: {}, inputs: {}, runtime };
}

const validReport = JSON.stringify({
  modules: [
    { source: 'src/a.js', dependencies: [{ resolved: 'src/b.js', couldNotResolve: false }] },
    { source: 'src/b.js', dependencies: [{ resolved: 'src/c.js', couldNotResolve: false }] },
    // a duplicate edge and an edge to a file outside the candidate set
    { source: 'src/a.js', dependencies: [{ resolved: 'src/b.js', couldNotResolve: false }, { resolved: 'src/external.js', couldNotResolve: false }] },
  ],
});

test('it carries the Analyzer shape and supports TS/JS/Vue only', () => {
  assert.equal(analyzer.id, 'dependency-cruiser');
  assert.deepEqual(analyzer.provides, []);
  assert.equal(analyzer.supports('typescript'), true);
  assert.equal(analyzer.supports('javascript'), true);
  assert.equal(analyzer.supports('vue'), true);
  assert.equal(analyzer.supports('python'), false);
});

test('a valid report becomes sorted, de-duplicated edges between candidate files', async () => {
  const result = await analyzer.run(context(fakeRuntime({ report: validReport })));
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.edges, [['src/a.js', 'src/b.js'], ['src/b.js', 'src/c.js']]);
});

test('a missing binary is unavailable with reason binary-missing, not a throw', async () => {
  const runtime = fakeRuntime({ binary: false, exec: { status: 1, stdout: '', stderr: 'spawnSync dependency-cruiser ENOENT' } });
  const result = await analyzer.run(context(runtime));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'binary-missing');
});

test('a non-zero exit is failed with reason exit-nonzero', async () => {
  const result = await analyzer.run(context(fakeRuntime({ exec: { status: 3, stdout: '', stderr: 'boom' } })));
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'exit-nonzero');
});

test('a report that cruised no module is degraded, not clean', async () => {
  const result = await analyzer.run(context(fakeRuntime({ report: '{"modules":[]}' })));
  assert.equal(result.status, 'degraded');
  assert.equal(result.reason, 'no-modules');
});

test('output that does not parse is failed with reason bad-output', async () => {
  const result = await analyzer.run(context(fakeRuntime({ report: 'not json' })));
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'bad-output');
});

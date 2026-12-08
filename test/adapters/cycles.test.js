// Requirement 2.3: cycle membership from the merged graph. The test covers a
// two-file cycle, a three-file chain in a cycle, a self-import, a diamond that is
// not a cycle and the absent-graph case (membership null, never false).

import test from 'node:test';
import assert from 'node:assert/strict';

import analyzer from '../../src/adapters/cycles/index.js';

function context(files, graph) {
  return { root: '.', files, languages: new Map(), options: {}, inputs: graph === undefined ? {} : { graph }, runtime: {} };
}

test('it is a graph consumer owning in_cycle', () => {
  assert.equal(analyzer.id, 'own/cycles');
  assert.deepEqual(analyzer.provides, ['in_cycle']);
  assert.deepEqual(analyzer.requires, ['graph']);
});

test('a two-file cycle is one group and both members are cyclic', async () => {
  const files = ['src/a.ts', 'src/b.ts'];
  const result = await analyzer.run(context(files, { edges: [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']] }));
  assert.equal(result.values['src/a.ts'].in_cycle, true);
  assert.equal(result.values['src/b.ts'].in_cycle, true);
  assert.deepEqual(result.cycles, [{ kind: 'module', members: ['src/a.ts', 'src/b.ts'] }]);
});

test('a three-file chain in a cycle is one sorted group', async () => {
  const files = ['src/a.ts', 'src/b.ts', 'src/c.ts'];
  const result = await analyzer.run(context(files, { edges: [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/c.ts'], ['src/c.ts', 'src/a.ts']] }));
  assert.ok(files.every((file) => result.values[file].in_cycle === true));
  assert.deepEqual(result.cycles, [{ kind: 'module', members: ['src/a.ts', 'src/b.ts', 'src/c.ts'] }]);
});

test('a self-import is its own group and is cyclic', async () => {
  const result = await analyzer.run(context(['src/x.ts'], { edges: [['src/x.ts', 'src/x.ts']] }));
  assert.equal(result.values['src/x.ts'].in_cycle, true);
  assert.deepEqual(result.cycles, [{ kind: 'module', members: ['src/x.ts'] }]);
});

test('a diamond is not a cycle', async () => {
  const files = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts'];
  const result = await analyzer.run(context(files, {
    edges: [['src/a.ts', 'src/b.ts'], ['src/a.ts', 'src/c.ts'], ['src/b.ts', 'src/d.ts'], ['src/c.ts', 'src/d.ts']],
  }));
  assert.ok(files.every((file) => result.values[file].in_cycle === false));
  assert.deepEqual(result.cycles, []);
});

test('an absent graph leaves membership null, never false', async () => {
  const files = ['src/a.ts', 'src/app.py'];
  const result = await analyzer.run(context(files, undefined));
  for (const file of files) {
    assert.equal(result.values[file].in_cycle, null, `${file} is not measured`);
    assert.notEqual(result.values[file].in_cycle, false);
  }
  assert.deepEqual(result.cycles, []);
});

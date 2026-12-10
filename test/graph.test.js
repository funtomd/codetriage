// The graph data behind the three MCP surfaces: edges as the slice holds them, the
// stable group id, the cuts, and the cap. Each fixture is the shape an agent meets:
// a two-file cycle, a three-file tangle where one cut is the clean one, a file
// outside every cycle, and a group past the cut cap.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { slice } from '../src/index.js';
import lines from '../src/adapters/lines/index.js';
import cycles from '../src/adapters/cycles/index.js';
import { CUTS_MEMBER_CAP, cycleId, detectCycleGroups, enrichCycleGroup, normaliseEdges } from '../src/core/graph.js';

function project(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ct-graph-'));
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(dir, ...relative.split('/'));
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  return dir;
}

function injected(edges) {
  return {
    id: 'test/injected-edges',
    provides: [],
    supports: () => true,
    async run() {
      return { status: 'ok', reason: null, edges, warnings: [] };
    },
  };
}

function groupOf(edges) {
  const sorted = normaliseEdges(edges);
  const [group] = detectCycleGroups(sorted).groups;
  return enrichCycleGroup(group.kind, group.members, sorted);
}

test('edges are deduplicated and sorted by from, then to', () => {
  assert.deepEqual(
    normaliseEdges([['b', 'c'], ['a', 'b'], ['a', 'b'], ['x'], [1, 'y']]),
    [['a', 'b'], ['b', 'c']],
  );
});

test('a two-file cycle is one group with both edges and two cuts', () => {
  const group = groupOf([['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']]);
  assert.match(group.id, /^cycle-[0-9a-f]{12}$/);
  assert.deepEqual(group.members, ['src/a.ts', 'src/b.ts']);
  assert.deepEqual(group.edges, [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']]);
  assert.deepEqual(group.cuts, [
    { edge: ['src/a.ts', 'src/b.ts'], components: 2, largest: 1 },
    { edge: ['src/b.ts', 'src/a.ts'], components: 2, largest: 1 },
  ], 'either direction breaks the pair into two components');
  assert.equal(group.note, null);
});

test('the id is stable across runs and differs between groups', () => {
  assert.equal(cycleId('module', ['src/a.ts', 'src/b.ts']), cycleId('module', ['src/a.ts', 'src/b.ts']));
  assert.notEqual(cycleId('module', ['src/a.ts', 'src/b.ts']), cycleId('module', ['src/a.ts', 'src/c.ts']));
  const first = groupOf([['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']]);
  const again = groupOf([['src/b.ts', 'src/a.ts'], ['src/a.ts', 'src/b.ts']]);
  assert.equal(first.id, again.id, 'edge order does not change the id');
});

test('a three-file tangle sorts its cuts by effect, the clean one first', () => {
  const group = groupOf([
    ['src/a.ts', 'src/b.ts'],
    ['src/b.ts', 'src/a.ts'],
    ['src/b.ts', 'src/c.ts'],
    ['src/c.ts', 'src/a.ts'],
  ]);
  assert.deepEqual(group.members, ['src/a.ts', 'src/b.ts', 'src/c.ts']);
  assert.deepEqual(group.cuts, [
    { edge: ['src/b.ts', 'src/c.ts'], components: 2, largest: 2 },
    { edge: ['src/c.ts', 'src/a.ts'], components: 2, largest: 2 },
    { edge: ['src/a.ts', 'src/b.ts'], components: 3, largest: 1 },
  ], 'fewest components first, then the smallest largest component');
  assert.equal(group.cuts[0].components, 2, 'the clean cut leaves one pair, not three singletons');
});

test('a file outside every cycle is in no group', () => {
  const sorted = normaliseEdges([['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']]);
  const { groups, cyclic } = detectCycleGroups(sorted);
  assert.equal(groups.length, 1);
  assert.equal(cyclic.has('src/c.ts'), false);
});

test('the slice carries the sorted edges and an enriched group, and no record gains a field', async () => {
  const dir = project({
    'src/a.ts': "import { b } from './b';\nexport const a = b;\n",
    'src/b.ts': "import { a } from './a';\nexport const b = a;\n",
    'src/c.ts': 'export const c = 1;\n',
  });
  try {
    const edges = [['src/b.ts', 'src/a.ts'], ['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']];
    const result = await slice(dir, { analyzers: [lines, injected(edges), cycles] });
    assert.deepEqual(result.edges, [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']], 'deduplicated and sorted');
    assert.equal(result.cycles.length, 1);
    const [group] = result.cycles;
    assert.equal(group.id, cycleId('module', ['src/a.ts', 'src/b.ts']));
    assert.deepEqual(group.edges, [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']]);
    assert.equal(group.cuts.length, 2);
    const isolated = result.files.find((file) => file.path === 'src/c.ts');
    assert.equal(isolated.in_cycle, false);
    for (const file of result.files) {
      assert.equal('edges' in file, false, 'edges are slice data, never a record field');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a group larger than the cap answers cuts null with a note', async () => {
  assert.equal(CUTS_MEMBER_CAP, 30);
  const members = Array.from({ length: 31 }, (_, index) => `src/m${String(index).padStart(2, '0')}.ts`);
  const files = Object.fromEntries(members.map((member) => [member, 'export const x = 1;\n']));
  const dir = project(files);
  try {
    const ring = members.map((member, index) => [member, members[(index + 1) % members.length]]);
    const result = await slice(dir, { analyzers: [lines, injected(ring), cycles] });
    assert.equal(result.cycles.length, 1);
    const [group] = result.cycles;
    assert.equal(group.members.length, 31);
    assert.equal(group.cuts, null);
    assert.match(group.note, /31 members exceeds the 30-member cap/);
    assert.equal(group.edges.length, 31, 'the group still carries its edges');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The graph page: one self-contained document built from the slice. These tests
// hold the offline contract (no external reference, no script source), the data
// contract (the embedded JSON is the slice's own file and edge set), the four
// levels the page folds that set onto, the problem edge flag the cycle groups
// decide, and the two promises a reader relies on: the same slice renders
// byte-identical, and a value nobody measured reaches the page as null rather
// than a zero.

import test from 'node:test';
import assert from 'node:assert/strict';

import pkg from '../package.json' with { type: 'json' };

import { render } from '../src/consumers/graph-html.js';
import { enrichCycleGroup } from '../src/core/graph.js';
import { sampleSlice } from './fixtures/slice-sample.js';

function payloadOf(html) {
  const match = html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'the data block is present');
  return JSON.parse(match[1]);
}

// Two modules, one cycle inside `alpha`, one plain import across the boundary:
// enough to tell a problem edge from an ordinary one without a real repository.
const crossEdges = [
  ['src/modules/alpha/a.ts', 'src/modules/alpha/b.ts'],
  ['src/modules/alpha/b.ts', 'src/modules/alpha/a.ts'],
  ['src/modules/alpha/a.ts', 'src/core/util.ts'],
  ['src/core/util.ts', 'src/modules/beta/c.ts'],
];
const crossSlice = {
  schema: 'metrics/v1',
  files: ['src/modules/alpha/a.ts', 'src/modules/alpha/b.ts', 'src/core/util.ts', 'src/modules/beta/c.ts'].map((p) => ({
    path: p,
    language: 'typescript',
    loc: 10,
    rloc: 8,
    dup_lines: null,
    in_cycle: p === 'src/modules/alpha/a.ts' || p === 'src/modules/alpha/b.ts' ? true : false,
    complexity: null,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
  })),
  edges: crossEdges,
  cycles: [enrichCycleGroup('module', ['src/modules/alpha/a.ts', 'src/modules/alpha/b.ts'], crossEdges)],
  clones: [],
};

test('the page references nothing external and loads no script', () => {
  const html = render(sampleSlice);
  assert.ok(!/https?:\/\//i.test(html), 'no external url');
  assert.ok(!/\/\/cdn/i.test(html), 'no cdn');
  assert.ok(!/<link/i.test(html), 'no link element');
  assert.ok(!/<script[^>]*\bsrc=/i.test(html), 'no external script source');
  assert.ok(!/\bfetch\s*\(/.test(html), 'no fetch');
  assert.ok(!/\bimport\s*\(/.test(html), 'no dynamic import');
});

test('the page names the library version it was written by', () => {
  const html = render(sampleSlice);
  assert.ok(html.includes(`<span class="ver">${pkg.version}</span>`), 'the header carries the version');
});

test('the header carries the project mark', () => {
  const html = render(sampleSlice);
  assert.equal((html.match(/class="mark"/g) ?? []).length, 1, 'one mark in the header');
  assert.match(html, /<header>\s*<div class="brand"><svg class="mark" viewBox="0 0 100 100" aria-hidden="true"/, 'it opens the header with the title, decorative');
});

test('the six views are offered and cycles is still the default', () => {
  const html = render(sampleSlice);
  for (const level of ['areas', 'modules', 'modfiles', 'tangle', 'files', 'cycles']) {
    assert.ok(html.includes(`data-view="${level}"`), `${level} level`);
  }
  assert.match(html, /data-view="cycles" aria-selected="true"/, 'cycles opens first');
  assert.match(html, /data-view="areas" aria-selected="false"/, 'the others start unselected');
  assert.ok(html.includes('id="reportTab"'), 'the tables are one tab away');
});

test('the embedded JSON keeps the slice files, edges and groups', () => {
  const data = payloadOf(render(sampleSlice));
  assert.equal(data.fields.length, 10, 'ten fields per row');
  assert.deepEqual(data.fields.slice(0, 2), ['path', 'score']);
  assert.equal(data.files.length, sampleSlice.files.length);
  assert.equal(data.edges.length, sampleSlice.edges.length);
  assert.equal(data.groups.length, sampleSlice.cycles.length);
  assert.deepEqual(data.files.map((row) => row[0]).sort(), ['src/a.ts', 'src/b.ts', 'src/c.py'], 'rows are the slice files');
});

test('a cycle group carries its members, cuts and external importer counts', () => {
  const data = payloadOf(render(sampleSlice));
  const group = data.groups[0];
  assert.equal(group.members.length, 2);
  assert.ok(group.cuts.length >= 1, 'the group has cuts');
  for (const cut of group.cuts) {
    assert.equal(typeof cut.components, 'number');
    assert.equal(typeof cut.largest, 'number');
    assert.equal(cut.edge.length, 2);
  }
  assert.deepEqual(group.externalImporters.map((entry) => entry[1]), [0, 0], 'nothing outside imports this cycle');
});

test('the module and area levels are folded from the payload, not shipped twice', () => {
  const data = payloadOf(render(crossSlice));
  assert.deepEqual(data.areas, ['src/core', 'src/modules']);
  assert.deepEqual(data.modules, ['src/core', 'src/modules/alpha', 'src/modules/beta']);
  // One index per file row, so the page can fold the one edge list itself.
  assert.equal(data.fileArea.length, data.files.length);
  assert.equal(data.fileModule.length, data.files.length);
  const at = (path) => data.files.findIndex((row) => row[0] === path);
  assert.equal(data.modules[data.fileModule[at('src/modules/alpha/a.ts')]], 'src/modules/alpha');
  assert.equal(data.areas[data.fileArea[at('src/modules/alpha/a.ts')]], 'src/modules');
  assert.equal(data.areas[data.fileArea[at('src/core/util.ts')]], 'src/core');
});

test('an edge that closes a cycle is flagged, an ordinary import is not', () => {
  const data = payloadOf(render(crossSlice));
  const flag = (from, to) => {
    const a = data.files.findIndex((row) => row[0] === from);
    const b = data.files.findIndex((row) => row[0] === to);
    const edge = data.edges.find((pair) => pair[0] === a && pair[1] === b);
    assert.ok(edge, `edge ${from} -> ${to} is in the payload`);
    return edge[2];
  };
  assert.equal(flag('src/modules/alpha/a.ts', 'src/modules/alpha/b.ts'), 1, 'a -> b closes the cycle');
  assert.equal(flag('src/modules/alpha/b.ts', 'src/modules/alpha/a.ts'), 1, 'b -> a closes it too');
  assert.equal(flag('src/modules/alpha/a.ts', 'src/core/util.ts'), 0, 'leaving the cycle is ordinary');
  assert.equal(flag('src/core/util.ts', 'src/modules/beta/c.ts'), 0, 'another ordinary import');
  assert.equal(data.edges.filter((edge) => edge[2] === 1).length, 2, 'exactly the two cycle edges are red');
});

test('focus narrows to depth 2 and announces its cap', () => {
  const html = render(sampleSlice);
  assert.match(html, /FOCUS_DEPTH = 2/, 'two steps out, both directions');
  assert.match(html, /FOCUS_NODES = 120/, 'node cap');
  assert.match(html, /FOCUS_EDGES = 400/, 'edge cap');
  assert.ok(html.includes("' neighbours shown'"), 'the panel says how much of the neighbourhood it shows');
  assert.ok(html.includes('id="back"'), 'a back control exists');
});

test('the tangle toggle exists and starts off', () => {
  const html = render(sampleSlice);
  assert.match(html, /id="onlyBad"[^>]*>only problematic</, 'the pilot\'s toggle is there');
  assert.ok(!/id="onlyBad"[^>]*class="[^"]*\bon\b/.test(html), 'not switched on in the markup');
  assert.match(html, /\bonlyBad = false\b/, 'the state starts off');
});

test('a value nobody measured arrives as null, never as zero', () => {
  const data = payloadOf(render(sampleSlice));
  const c = data.files.find((row) => row[0] === 'src/c.py');
  const at = (field) => c[data.fields.indexOf(field)];
  assert.equal(at('loc'), 50);
  assert.equal(at('dup_lines'), null);
  assert.equal(at('in_cycle'), null);
  assert.equal(at('max_cx_per_fn'), null);
});

test('two renders of one slice are byte-identical and carry no machine path', () => {
  const first = render(sampleSlice);
  const second = render(sampleSlice);
  assert.equal(first, second);
  assert.ok(!/[A-Za-z]:[\\/]/.test(first), 'no absolute drive path');
});

// The budget is about the page, not about the snapshot someone made of it: 3 000
// files and ~6 800 edges is the size of the repository this page is written for.
function syntheticSlice(fileCount, moduleCount) {
  const perModule = Math.ceil(fileCount / moduleCount);
  const files = [];
  for (let at = 0; at < fileCount; at += 1) {
    const module = String(Math.floor(at / perModule)).padStart(2, '0');
    const index = String(at % perModule).padStart(3, '0');
    files.push({
      path: `src/modules/module-${module}/file-${index}.ts`,
      language: 'typescript',
      loc: 40 + (at % 90),
      rloc: 35 + (at % 80),
      dup_lines: at % 3 === 0 ? 4 : 0,
      in_cycle: false,
      complexity: at % 40,
      logic_complexity: at % 70,
      long_method: at % 5,
      max_cx_per_fn: 2 + (at % 12),
    });
  }
  const paths = files.map((file) => file.path);
  const cycles = [];
  const cyclic = new Set();
  for (let at = 0; at + 3 < fileCount; at += 371) {
    const members = [paths[at], paths[at + 1], paths[at + 2], paths[at + 3]].sort();
    const internal = members.map((path, index) => [path, members[(index + 1) % members.length]]);
    for (const path of members) cyclic.add(path);
    cycles.push(enrichCycleGroup('module', members, internal));
  }
  for (const file of files) file.in_cycle = cyclic.has(file.path);

  const edges = [];
  for (let at = 0; at < fileCount; at += 1) {
    if (at > 0) edges.push([paths[at - 1], paths[at]]);
    if (at >= 3) edges.push([paths[at - 3], paths[at]]);
    if (at % 4 === 0 && at + 7 < fileCount) edges.push([paths[at], paths[at + 7]]);
  }
  for (const group of cycles) edges.push(...group.edges);
  return { schema: 'metrics/v1', files, edges, cycles, clones: [] };
}

test('the page stays inside its size budget on a 3 000-file slice', () => {
  const html = render(syntheticSlice(3000, 50));
  const bytes = Buffer.byteLength(html, 'utf8');
  assert.ok(bytes <= 1.2 * 1024 * 1024, `${bytes} bytes is over the 1.2 MB budget`);
  assert.equal(render(syntheticSlice(3000, 50)), html, 'the synthetic page is deterministic too');
});

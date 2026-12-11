// The graph page: one self-contained document built from the slice. These tests
// hold the offline contract (no external reference, no script source), the data
// contract (the embedded JSON is the slice's own file and edge set) and the two
// promises a reader relies on: the same slice renders byte-identical, and a value
// nobody measured reaches the page as null rather than a zero.

import test from 'node:test';
import assert from 'node:assert/strict';

import { render } from '../src/consumers/graph-html.js';
import { sampleSlice } from './fixtures/slice-sample.js';

function payloadOf(html) {
  const match = html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'the data block is present');
  return JSON.parse(match[1]);
}

test('the page references nothing external and loads no script', () => {
  const html = render(sampleSlice);
  assert.ok(!/https?:\/\//i.test(html), 'no external url');
  assert.ok(!/\/\/cdn/i.test(html), 'no cdn');
  assert.ok(!/<link/i.test(html), 'no link element');
  assert.ok(!/<script[^>]*\bsrc=/i.test(html), 'no external script source');
});

test('the three views are offered and cycles is the default', () => {
  const html = render(sampleSlice);
  assert.ok(html.includes('data-view="cycles"'), 'cycles view');
  assert.ok(html.includes('data-view="folders"'), 'folders view');
  assert.ok(html.includes('data-view="all"'), 'all modules view');
  assert.match(html, /data-view="cycles" aria-selected="true"/, 'cycles opens first');
});

test('the embedded JSON parses and carries the slice files, edges and groups', () => {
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

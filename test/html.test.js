// The human page: one self-contained document that carries both halves of the slice.
// These tests hold the offline contract (no external reference), the one-page promise
// (the tables and the graph live in the same file, in the pilot's palette), the content
// of every block, the urgency heat on the ranked rows, and the promise that the same
// slice renders byte-identical.

import test from 'node:test';
import assert from 'node:assert/strict';

import pkg from '../package.json' with { type: 'json' };

import { render } from '../src/consumers/html.js';
import { sampleSlice } from './fixtures/slice-sample.js';

test('the page references no http or https resource', () => {
  const html = render(sampleSlice);
  assert.ok(!/https?:\/\//i.test(html), 'no external url');
  assert.ok(!/<link/i.test(html), 'no stylesheet link');
  assert.ok(!/<script[^>]*\bsrc=/i.test(html), 'no external script');
});

test('the page names the version it was written by', () => {
  const html = render(sampleSlice);
  assert.ok(html.includes(`<span class="ver">${pkg.version}</span>`), 'the header carries the version');
  assert.equal((html.match(/class="ver"/g) ?? []).length, 1, 'once, in the title');
});

test('the header carries the project mark, once, and the mark is decorative', () => {
  const html = render(sampleSlice);
  assert.equal((html.match(/class="mark"/g) ?? []).length, 1, 'one mark in the header');
  assert.match(html, /<header>\s*<div class="brand"><svg class="mark" viewBox="0 0 100 100" aria-hidden="true"/, 'it opens the header with the title, unnamed because the title names the project');
  assert.ok(html.includes('fill="#D79702"'), 'the brand amber on the top bar');
});

test('the report and the graph are one document in the pilot palette', () => {
  const html = render(sampleSlice);
  for (const marker of ['<section id="counts">', '<section id="files">', '<section id="cycles">', '<section id="clones">', '<section id="analyzers">', '<section id="weights">']) {
    assert.ok(html.includes(marker), `block ${marker}`);
  }
  assert.ok(html.includes('src/a.ts'), 'a file row');
  assert.ok(html.includes('src/c.py'), 'another file row');
  assert.ok(html.includes('<script type="application/json" id="data">'), 'the graph payload is in the same file');
  assert.ok(html.includes('id="gl"'), 'the graph stage is in the same file');
  assert.ok(html.includes('id="reportTab"'), 'the tables are one tab away');
  assert.ok(/--bg:#0d1117/.test(html), 'the pilot palette');
});

test('the ranked files carry the urgency heat, read off the rank', () => {
  const html = render(sampleSlice);
  const rows = html.match(/<tr( class="(?:hot|warm)")?><td>src\//g) ?? [];
  assert.equal(rows.length, sampleSlice.files.length, 'every ranked row is marked or plain');
  assert.equal((html.match(/<tr class="hot">/g) ?? []).length, 1, 'three files give exactly one red row');
  assert.equal((html.match(/<tr class="warm">/g) ?? []).length, 0, 'and no amber band yet');
  assert.ok(html.includes('.report tr.hot>td{'), 'the red band is styled');
  assert.ok(html.includes('<span class="cyc">true</span>'), 'a file in a cycle is marked');
  assert.ok(!html.includes('<span class="cyc">false</span>'), 'a file outside one is not');
  assert.ok(html.includes('<span class="hint">the top 5% in red'), 'the heat explains itself under the heading');
});

test('every analyzer is listed with its status, and a failing one carries its reason', () => {
  const slice = {
    ...sampleSlice,
    meta: {
      ...sampleSlice.meta,
      analyzers: [
        { id: 'own/lines', status: 'ok', reason: null },
        { id: 'jscpd', status: 'failed', reason: 'binary-missing' },
      ],
    },
  };
  const html = render(slice);
  assert.ok(html.includes('own/lines'));
  assert.ok(html.includes('jscpd'));
  assert.ok(html.includes('failed'));
  assert.ok(html.includes('binary-missing'));
});

test('cycle groups and clone pairs carry their members and line ranges', () => {
  const html = render(sampleSlice);
  assert.ok(html.includes('src/a.ts') && html.includes('src/b.ts'), 'cycle members');
  assert.ok(html.includes('src/a.ts:1-10'), 'clone range a');
  assert.ok(html.includes('src/b.ts:5-14'), 'clone range b');
});

test('two renders of one slice are byte-identical and carry no machine path', () => {
  const first = render(sampleSlice);
  const second = render(sampleSlice);
  assert.equal(first, second);
  assert.ok(!/[A-Za-z]:[\\/]/.test(first), 'no absolute drive path');
});

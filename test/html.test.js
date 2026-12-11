// The human page: one self-contained document that carries both halves of the slice.
// These tests hold the offline contract (no external reference), the one-page promise
// (the tables and the graph live in the same file, in the pilot's palette), the
// content of every block, and the promise that the same slice renders byte-identical.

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
  assert.ok(html.includes(`<span class="ver">${pkg.version}</span>`), 'the h1 carries the version');
  assert.equal((html.match(/class="ver"/g) ?? []).length, 1, 'once, in the title');
});

test('the report and the graph are one document in the pilot palette', () => {
  const html = render(sampleSlice);
  for (const marker of ['<section id="counts">', '<section id="files">', '<section id="cycles">', '<section id="clones">', '<section id="analyzers">']) {
    assert.ok(html.includes(marker), `block ${marker}`);
  }
  assert.ok(html.includes('<script type="application/json" id="data">'), 'the graph payload is in the same file');
  assert.ok(html.includes('id="gl"'), 'the graph stage is in the same file');
  assert.ok(/--bg:#0f1216/.test(html), 'the pilot palette');
  assert.ok(html.includes('codetriage'), 'one title for one page');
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

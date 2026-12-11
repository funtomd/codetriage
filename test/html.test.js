// The tables page, its own artifact: these tests hold the offline contract (no
// external reference), the promise that it carries the tables and never the picture
// (no canvas, no graph payload, no view tabs), the content of every block, and the
// promise that the same slice renders byte-identical.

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

test('the tables page carries no graph markup', () => {
  const html = render(sampleSlice);
  assert.ok(!html.includes('<canvas'), 'no canvas');
  assert.ok(!html.includes('id="gl"'), 'no graph stage');
  assert.ok(!html.includes('data-view='), 'no view tabs');
  assert.ok(!html.includes('data-level='), 'no level switches');
  assert.ok(!html.includes('<script'), 'no script at all');
  assert.ok(!html.includes('id="data"'), 'no embedded graph payload');
  assert.ok(!html.includes('id="svg"'), 'no svg stage');
});

test('the header carries the project mark, once, and the mark is decorative', () => {
  const html = render(sampleSlice);
  assert.equal((html.match(/class="mark"/g) ?? []).length, 1, 'one mark in the header');
  assert.match(html, /<header>\s*<svg class="mark" viewBox="0 0 100 100" aria-hidden="true"/, 'it opens the header, unnamed because the title names the project');
  assert.ok(html.includes('fill="#D79702"'), 'the brand amber on the top bar');
});

test('the four blocks are present with the expected content', () => {
  const html = render(sampleSlice);
  for (const marker of ['<section id="counts">', '<section id="files">', '<section id="cycles">', '<section id="clones">', '<section id="analyzers">', '<section id="weights">']) {
    assert.ok(html.includes(marker), `block ${marker}`);
  }
  assert.ok(html.includes('src/a.ts'), 'a file row');
  assert.ok(html.includes('src/c.py'), 'another file row');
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

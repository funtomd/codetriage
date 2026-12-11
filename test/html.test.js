// Requirement 4.4 (every analyzer with its status and the reason of a failing one)
// and 9.1/9.2/9.3 (offline with no external reference, the four blocks present, and
// a byte-identical render with no timestamp or machine path).

import test from 'node:test';
import assert from 'node:assert/strict';

import pkg from '../package.json' with { type: 'json' };

import { render } from '../src/consumers/html.js';
import { sampleSlice } from './fixtures/slice-sample.js';

test('the page names the library version it was written by', () => {
  const html = render(sampleSlice);
  assert.ok(html.includes(`<span class="ver">${pkg.version}</span>`), 'the h1 carries the version');
  assert.equal((html.match(/class="ver"/g) ?? []).length, 1, 'once, in the title');
});

test('the page references no http or https resource and carries no script', () => {
  const html = render(sampleSlice);
  assert.ok(!/https?:\/\//i.test(html), 'no external url');
  assert.ok(!/<script/i.test(html), 'no script tag');
});

test('the four blocks are present with the expected content', () => {
  const html = render(sampleSlice);
  for (const marker of ['id="files"', 'id="cycles"', 'id="clones"', 'id="analyzers"']) {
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

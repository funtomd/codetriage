// Requirement 2.5 (a file outside the four 0.1 languages never appears) and 3.2
// (byte-ordered POSIX paths, independent of where the tree is checked out). The
// fixture is a small tree with a vendor directory, a hidden cache directory, a
// Markdown file and two supported files.

import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { walk, languageOf } from '../src/core/files.js';
import { createRuntime } from '../src/core/runtime.js';

const root = fileURLToPath(new URL('./fixtures/walk', import.meta.url));
const runtime = createRuntime();

test('the walk returns only the supported files, as sorted POSIX relative paths', () => {
  assert.deepEqual(walk(runtime, root), [
    { path: 'src/a.ts', language: 'typescript' },
    { path: 'src/b.py', language: 'python' },
  ]);
});

test('a vendor (node_modules) directory is skipped', () => {
  const paths = walk(runtime, root).map((file) => file.path);
  assert.ok(!paths.some((p) => p.includes('node_modules')), 'no file under node_modules');
});

test('a hidden cache directory is skipped', () => {
  const paths = walk(runtime, root).map((file) => file.path);
  assert.ok(!paths.some((p) => p.startsWith('.cache')), 'no file under .cache');
});

test('a Markdown file is skipped because its language is outside the four', () => {
  const paths = walk(runtime, root).map((file) => file.path);
  assert.ok(!paths.includes('notes.md'));
  assert.equal(languageOf('notes.md'), null);
});

test('every returned path is unique and in byte order', () => {
  const paths = walk(runtime, root).map((file) => file.path);
  assert.equal(new Set(paths).size, paths.length, 'no duplicate path');
  const sorted = [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  assert.deepEqual(paths, sorted);
});

test('the language map covers the four 0.1 languages', () => {
  assert.equal(languageOf('x.ts'), 'typescript');
  assert.equal(languageOf('x.jsx'), 'javascript');
  assert.equal(languageOf('x.vue'), 'vue');
  assert.equal(languageOf('x.py'), 'python');
  assert.equal(languageOf('x.rb'), null);
});

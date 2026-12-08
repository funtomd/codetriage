// Requirement 2.4: loc and rloc come from the built-in line counter. The test
// covers an empty file, a file of blank lines, a file with a byte-order mark and a
// file that disappeared between the walk and the run.

import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import analyzer, { countLines } from '../../src/adapters/lines/index.js';
import { createRuntime } from '../../src/core/runtime.js';
import { walk } from '../../src/core/files.js';

const root = fileURLToPath(new URL('../fixtures/walk', import.meta.url));

function context(runtime, files) {
  return { root, files, languages: new Map(), options: {}, inputs: {}, runtime };
}

test('the adapter carries the Analyzer shape and supports all four languages', () => {
  assert.equal(analyzer.id, 'own/lines');
  assert.deepEqual(analyzer.provides, ['loc', 'rloc']);
  for (const language of ['typescript', 'javascript', 'vue', 'python']) {
    assert.equal(analyzer.supports(language), true);
  }
  assert.equal(analyzer.supports('ruby'), false);
});

test('an empty file is zero lines', () => {
  assert.deepEqual(countLines(''), { loc: 0, rloc: 0 });
});

test('a file of blank lines counts the physical lines but no real ones', () => {
  assert.deepEqual(countLines('\n\n\n'), { loc: 3, rloc: 0 });
});

test('a byte-order mark is stripped before counting', () => {
  assert.deepEqual(countLines('\uFEFFa\nb\n'), { loc: 2, rloc: 2 });
});

test('a trailing newline does not add a phantom line', () => {
  assert.deepEqual(countLines('a\n\nb'), { loc: 3, rloc: 2 });
  assert.deepEqual(countLines('a\nb\n'), { loc: 2, rloc: 2 });
});

test('it counts the real fixture files it is given', async () => {
  const runtime = createRuntime();
  const files = walk(runtime, root).map((file) => file.path);
  const result = await analyzer.run(context(runtime, files));
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.values['src/a.ts'], { loc: 5, rloc: 4 });
  assert.deepEqual(result.values['src/b.py'], { loc: 6, rloc: 4 });
});

test('a file that disappeared between the walk and the run is skipped, not fatal', async () => {
  const runtime = createRuntime({
    readText(target) {
      if (target.endsWith('a.ts')) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
      return 'x\ny\n';
    },
  });
  const result = await analyzer.run(context(runtime, ['src/a.ts', 'src/b.py']));
  assert.equal(result.status, 'ok');
  assert.ok(!('src/a.ts' in result.values), 'the vanished file has no value');
  assert.deepEqual(result.values['src/b.py'], { loc: 2, rloc: 2 });
  assert.ok(result.warnings.some((w) => w.includes('src/a.ts')));
});

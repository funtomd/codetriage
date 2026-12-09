// Requirement 4.1 (an absent or failing analyzer is a recorded status) and 2.2
// (the field is null when the analyzer did not run, and a measured zero is 0). The
// adapter is driven through a hand-written runtime so each outcome is exact: a pair
// inside one file, a pair across two files, an absent report and a missing binary.

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import analyzer from '../../src/adapters/jscpd/index.js';

const root = fileURLToPath(new URL('../fixtures/dup-js', import.meta.url));
const files = ['one.js', 'two.js'];

function fakeRuntime({ binary = true, exec = { status: 0, stdout: '', stderr: '' }, report = '{"duplicates":[]}', throwOnRead = false } = {}) {
  return {
    sep: '\\',
    join: (...parts) => path.join(...parts),
    exists: () => binary,
    mkdtemp: () => 'TMP',
    execFile: () => exec,
    readText: () => {
      if (throwOnRead) throw Object.assign(new Error('not found'), { code: 'ENOENT' });
      return report;
    },
    remove: () => {},
  };
}

function context(runtime) {
  return { root, files, languages: new Map(), options: {}, inputs: {}, runtime };
}

test('it carries the Analyzer shape and owns dup_lines', () => {
  assert.equal(analyzer.id, 'jscpd');
  assert.deepEqual(analyzer.provides, ['dup_lines']);
});

test('a pair inside one file counts the union of its ranges once', async () => {
  const report = JSON.stringify({
    duplicates: [{ firstFile: 'one.js', firstStart: 1, firstEnd: 5, secondFile: 'one.js', secondStart: 3, secondEnd: 8 }],
  });
  const result = await analyzer.run(context(fakeRuntime({ report })));
  assert.equal(result.status, 'ok');
  assert.equal(result.values['one.js'].dup_lines, 8); // union of 1..5 and 3..8
});

test('a pair across two files counts one range on each', async () => {
  const report = JSON.stringify({
    duplicates: [{ firstFile: 'one.js', firstStart: 1, firstEnd: 5, secondFile: 'two.js', secondStart: 10, secondEnd: 14 }],
  });
  const result = await analyzer.run(context(fakeRuntime({ report })));
  assert.equal(result.values['one.js'].dup_lines, 5);
  assert.equal(result.values['two.js'].dup_lines, 5);
});

test('a measured zero is 0, not null, when the analyzer ran and found nothing', async () => {
  const result = await analyzer.run(context(fakeRuntime({ report: '{"duplicates":[]}' })));
  assert.equal(result.status, 'ok');
  assert.equal(result.values['one.js'].dup_lines, 0);
  assert.equal(result.values['two.js'].dup_lines, 0);
});

test('an absent report is degraded with no measured values', async () => {
  const result = await analyzer.run(context(fakeRuntime({ throwOnRead: true })));
  assert.equal(result.status, 'degraded');
  assert.equal(result.reason, 'no-modules');
  assert.deepEqual(result.values, {});
});

test('a missing binary is unavailable with reason binary-missing', async () => {
  const result = await analyzer.run(context(fakeRuntime({ binary: false, exec: { status: 1, stdout: '', stderr: 'spawnSync jscpd ENOENT' } })));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'binary-missing');
});

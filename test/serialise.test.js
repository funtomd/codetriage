// Requirement 2.1 (eleven keys, alphabetical), 3.1/3.2 (byte-identical, rows by
// path in byte order) and 3.3 (UTF-8, no byte-order mark, one trailing newline).

import test from 'node:test';
import assert from 'node:assert/strict';

import { KEY_ORDER, toNdjson, recordOf } from '../src/core/serialise.js';
import { sampleSlice } from './fixtures/slice-sample.js';

const EXPECTED_KEYS = [
  'complexity',
  'dup_lines',
  'in_cycle',
  'language',
  'loc',
  'logic_complexity',
  'long_method',
  'max_cx_per_fn',
  'path',
  'rloc',
  'v',
];

test('KEY_ORDER is the eleven schema keys in alphabetical order', () => {
  assert.deepEqual([...KEY_ORDER], EXPECTED_KEYS);
  assert.deepEqual([...KEY_ORDER].sort(), EXPECTED_KEYS);
});

test('every line carries exactly the eleven keys in alphabetical order', () => {
  const text = toNdjson(sampleSlice);
  const lines = text.trimEnd().split('\n');
  for (const line of lines) {
    const record = JSON.parse(line);
    assert.deepEqual(Object.keys(record), EXPECTED_KEYS);
    assert.equal(record.v, 1);
  }
});

test('rows are sorted by path in byte order', () => {
  const text = toNdjson(sampleSlice);
  const paths = text.trimEnd().split('\n').map((line) => JSON.parse(line).path);
  assert.deepEqual(paths, ['src/a.ts', 'src/b.ts', 'src/c.py']);
});

test('the output is UTF-8 with no byte-order mark and a trailing newline', () => {
  const text = toNdjson(sampleSlice);
  assert.notEqual(text.charCodeAt(0), 0xfeff, 'no byte-order mark');
  assert.ok(text.endsWith('\n'), 'ends with a newline');
  assert.ok(!text.endsWith('\n\n'), 'exactly one trailing newline');
});

test('two serialisations of the same slice are byte-identical', () => {
  assert.equal(toNdjson(sampleSlice), toNdjson(sampleSlice));
});

test('null stays null and is never written as 0 or false', () => {
  const record = recordOf({
    path: 'src/x.ts',
    language: 'typescript',
    loc: 5,
    rloc: 4,
    complexity: null,
    logic_complexity: null,
    max_cx_per_fn: null,
    long_method: null,
    in_cycle: null,
    dup_lines: null,
  });
  assert.equal(record.complexity, null);
  assert.equal(record.in_cycle, null);
  assert.equal(record.dup_lines, null);
});

test('a float is refused because metrics/v1 forbids it', () => {
  assert.throws(
    () => recordOf({ path: 'src/x.ts', language: 'typescript', loc: 1.5, rloc: 1, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: null, dup_lines: null }),
    TypeError,
  );
});

test('an empty slice is the empty string', () => {
  assert.equal(toNdjson({ schema: 'metrics/v1', files: [] }), '');
});

test('a slice of the wrong schema is a programming error', () => {
  assert.throws(() => toNdjson({ schema: 'metrics/v2', files: [] }), TypeError);
});

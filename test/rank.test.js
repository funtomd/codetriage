// Requirement 6.1 (the documented formula and the tie-break), 6.2 (a single
// field excludes null and reports the count) and 6.3 (the weights used are
// recorded, defaults when none are given).

import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_WEIGHTS, score, rank } from '../src/core/rank.js';

function file(overrides = {}) {
  return {
    path: 'src/x.ts',
    language: 'typescript',
    loc: 1,
    rloc: 1,
    complexity: null,
    logic_complexity: null,
    max_cx_per_fn: null,
    long_method: null,
    in_cycle: false,
    dup_lines: 0,
    ...overrides,
  };
}

test('the composite score follows the documented formula', () => {
  const subject = file({ rloc: 400, dup_lines: 400, in_cycle: true });
  // n_rloc = 1, n_dup = 1, n_cycle = 1, the rest 0 -> (35 + 25 + 25) / 100
  assert.equal(score(subject), 0.85);
});

test('a null or zero term contributes zero, not a penalty', () => {
  // n_rloc = 200/400 = 0.5 -> 0.5 * 35 / 100
  assert.equal(score(file({ rloc: 200, dup_lines: 0, in_cycle: false })), 0.175);
});

test('the default composite is ordered by score', () => {
  const big = file({ path: 'src/big.ts', rloc: 400, dup_lines: 400, in_cycle: true });
  const small = file({ path: 'src/small.ts', rloc: 20, dup_lines: 0, in_cycle: false });
  const result = rank({ schema: 'metrics/v1', files: [small, big] });
  assert.equal(result.metric, 'composite');
  assert.deepEqual(result.files.map((f) => f.path), ['src/big.ts', 'src/small.ts']);
});

test('equal scores break by in_cycle true first', () => {
  // Both score 0.60; the cyclic file wins the tie.
  const cyclic = file({ path: 'src/cyclic.ts', rloc: 400, dup_lines: 0, in_cycle: true });
  const acyclic = file({ path: 'src/acyclic.ts', rloc: 400, dup_lines: 400, in_cycle: false });
  const result = rank({ schema: 'metrics/v1', files: [acyclic, cyclic] });
  assert.deepEqual(result.files.map((f) => f.path), ['src/cyclic.ts', 'src/acyclic.ts']);
});

test('equal scores and equal cycle and rloc break by path ascending', () => {
  const z = file({ path: 'z.ts', rloc: 100, dup_lines: 0 });
  const a = file({ path: 'a.ts', rloc: 100, dup_lines: 0 });
  const result = rank({ schema: 'metrics/v1', files: [z, a] });
  assert.deepEqual(result.files.map((f) => f.path), ['a.ts', 'z.ts']);
});

test('the default weights are recorded in the response', () => {
  const result = rank({ schema: 'metrics/v1', files: [file()] });
  assert.equal(result.weights.rloc, 35);
  assert.equal(result.weights.long_method, 2);
  assert.equal(result.weights, DEFAULT_WEIGHTS);
});

test('configured weights are used when given', () => {
  const result = rank({ schema: 'metrics/v1', files: [file({ rloc: 400 })] }, { weights: { rloc: 10 } });
  assert.deepEqual(result.weights, { rloc: 10 });
  assert.equal(result.files[0].score, 1); // n_rloc = 1, the only term
});

test('a single-metric ranking excludes null and reports the excluded count', () => {
  const measured = file({ path: 'src/a.ts', dup_lines: 50 });
  const unmeasured = file({ path: 'src/b.ts', dup_lines: null });
  const result = rank({ schema: 'metrics/v1', files: [measured, unmeasured] }, { metric: 'dup_lines' });
  assert.equal(result.metric, 'dup_lines');
  assert.equal(result.excluded, 1);
  assert.deepEqual(result.files.map((f) => f.path), ['src/a.ts']);
});

test('the unavailable set names the fields no file measured', () => {
  const result = rank({ schema: 'metrics/v1', files: [file(), file({ path: 'src/y.ts' })] });
  assert.ok(result.unavailable.includes('max_cx_per_fn'));
  assert.ok(!result.unavailable.includes('rloc'));
});

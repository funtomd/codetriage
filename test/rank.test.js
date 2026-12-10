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


test('a field null in every record is unavailable, a field null in some is not', () => {
  // 12.11: the run-level rule, and the invariant that both records are scored against the
  // same maximum, so a partial null cannot silently change the denominator.
  const allNull = rank({ files: [file({ path: 'a.ts' }), file({ path: 'b.ts' })] });
  assert.ok(allNull.unavailable.includes('complexity'), 'nobody measured it, so it is unavailable');
  assert.ok(allNull.unavailable.includes('long_method'));

  const partial = rank({
    files: [
      file({ path: 'src/a.ts', rloc: 400, complexity: 2, logic_complexity: 1, max_cx_per_fn: 2, long_method: 0 }),
      file({ path: 'migrations/b.ts', rloc: 400 }),
    ],
  });
  assert.ok(!partial.unavailable.includes('complexity'), 'measured for one file, so the term is active');
  assert.ok(!partial.unavailable.includes('long_method'));
  assert.equal(partial.files.find((entry) => entry.path === 'migrations/b.ts').complexity, null, 'the record keeps its null');

  // The null contributes 0 to its own term; rloc is 400 in both, so only that term differs
  // and the missing one cannot push the file above the measured one by shifting the scale.
  const measured = partial.files.find((entry) => entry.path === 'src/a.ts');
  const unmeasured = partial.files.find((entry) => entry.path === 'migrations/b.ts');
  assert.equal(unmeasured.score, 0.35, 'only rloc 400/400 contributes');
  assert.ok(measured.score > unmeasured.score, 'the measured file is ranked worse, not better');
});


test('the composite score never falls when a term grows (monotone in every term)', () => {
  // One term at a time: raise the value and the score must not drop. A divisor change that
  // inverts a term, or a term accidentally subtracted, fails here.
  const cases = [
    ['rloc', { rloc: 10 }, { rloc: 200 }],
    ['dup_lines', { rloc: 200, dup_lines: 10 }, { rloc: 200, dup_lines: 120 }],
    ['in_cycle', { in_cycle: false }, { in_cycle: true }],
    ['max_cx_per_fn', { max_cx_per_fn: 1 }, { max_cx_per_fn: 12 }],
    ['logic_complexity', { logic_complexity: 2 }, { logic_complexity: 40 }],
    ['long_method', { long_method: 0 }, { long_method: 3 }],
  ];
  for (const [field, low, high] of cases) {
    const before = score(file({ path: 'a.ts', rloc: 100, ...low }));
    const after = score(file({ path: 'a.ts', rloc: 100, ...high }));
    assert.ok(after >= before, `${field}: ${before} -> ${after}`);
    assert.ok(after > before, `${field} actually moves the score`);
  }
});

test('the divisors put p95 at the ceiling and stay linear below it (calibration)', () => {
  // p95 of the three measured repositories: 11-28 CCN for max_cx_per_fn and 32-65 for the
  // cognitive sum. The divisisors are 15 and 50, so at those values the term is 1.0 and any
  // larger value is capped; below them the term is linear. This is the intent, not the host.
  const withMax = (value) => score(file({ path: 'a.ts', rloc: 0, max_cx_per_fn: value }));
  assert.ok(Math.abs(withMax(15) - withMax(60)) < 1e-9, 'max_cx_per_fn is capped from 15 on');
  assert.ok(Math.abs(withMax(7.5) - withMax(15) / 2) < 1e-9, 'and linear below it');

  const withLogic = (value) => score(file({ path: 'a.ts', rloc: 0, logic_complexity: value }));
  assert.ok(Math.abs(withLogic(50) - withLogic(200)) < 1e-9, 'logic_complexity is capped from 50 on');
  assert.ok(Math.abs(withLogic(25) - withLogic(50) / 2) < 1e-9, 'and linear below it');
});

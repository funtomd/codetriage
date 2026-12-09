// own/lizard behaviour: the four complexity fields from the lizard CSV, presented
// and absent states, and the long_method / max rules. Driven by a fake runtime, no
// network.

import test from 'node:test';
import assert from 'node:assert/strict';

import analyzer from '../../src/adapters/lizard/index.js';
import { makeRuntime } from '../fixtures/fake-runtime.js';

const CSV = [
  '37,2,138,4,41,"calculateProgressChange@90-130@a.ts","a.ts","calculateProgressChange","calc( x , y )",90,130,2',
  '6,1,57,2,7,"isDueForReview@146-152@a.ts","a.ts","isDueForReview","isDue( x )",146,152,1',
].join('\n');

function context(runtime) {
  return {
    root: '.',
    files: ['a.ts', 'b.ts', 'c.py'],
    languages: new Map([['a.ts', 'typescript'], ['b.ts', 'typescript'], ['c.py', 'python']]),
    inputs: {},
    options: {},
    runtime,
  };
}

test('it owns the four complexity fields for TypeScript, JavaScript, Vue and Python', () => {
  assert.equal(analyzer.id, 'own/lizard');
  assert.deepEqual(analyzer.provides, ['complexity', 'logic_complexity', 'max_cx_per_fn', 'long_method']);
  assert.equal(analyzer.supports('typescript'), true);
  assert.equal(analyzer.supports('javascript'), true);
  assert.equal(analyzer.supports('vue'), true);
  assert.equal(analyzer.supports('python'), true);
});

test('file sums, max and long-method count come from the lizard rows', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, lizardRuns: { typescript: { status: 0, stdout: CSV } } });
  const result = await analyzer.run(context(runtime));
  assert.equal(result.status, 'ok');
  // a.ts: CogC 2+1=3, CCN 2+1=3, max 2, NLOC 37>10 and 6 not -> one long method
  assert.deepEqual(result.values['a.ts'], { complexity: 3, logic_complexity: 3, max_cx_per_fn: 2, long_method: 1 });
  // a measured file with no rows is a zero, not null
  assert.deepEqual(result.values['b.ts'], { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 });
  assert.deepEqual(result.values['c.py'], { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 });
});

test('no Python interpreter is unavailable with reason lizard-missing', async () => {
  const result = await analyzer.run(context(makeRuntime({ python: {} })));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'lizard-missing');
  assert.deepEqual(result.values, {});
});

test('Python present but lizard missing is unavailable and lizard is not run', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: false });
  const result = await analyzer.run(context(runtime));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'lizard-missing');
  assert.ok(!runtime.calls.some((call) => call.includes('-Ecognitive')), 'lizard never parsed files');
});

test('migrations are out of the complexity scope (measured null, not zero)', async () => {
  const CSV = '50,4,200,1,50,"run@1-50@migrations/x.ts","migrations/x.ts","run","run( )",1,50,9';
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, lizardRuns: { typescript: { status: 0, stdout: CSV } } });
  const ctx = {
    root: '.',
    files: ['src/a.ts', 'migrations/x.ts'],
    languages: new Map([['src/a.ts', 'typescript'], ['migrations/x.ts', 'typescript']]),
    inputs: {},
    options: {},
    runtime,
  };
  const result = await analyzer.run(ctx);
  assert.equal(result.status, 'ok');
  assert.ok(!('migrations/x.ts' in result.values), 'the migration file is not measured for complexity');
  assert.ok('src/a.ts' in result.values);
});

test('JavaScript (.cjs) and Vue files are measured, each under its own lizard language', async () => {
  const JS = '4,2,20,1,4,"run@1-4@src/tool.cjs","src/tool.cjs","run","run( )",1,4,2';
  const VUE = '12,3,60,0,12,"setup@1-12@src/Card.vue","src/Card.vue","setup","setup( )",1,12,5';
  const runtime = makeRuntime({
    python: { py: 0 },
    lizard: true,
    lizardRuns: { javascript: { status: 0, stdout: JS }, vue: { status: 0, stdout: VUE } },
  });
  const ctx = {
    root: '.',
    files: ['src/tool.cjs', 'src/Card.vue'],
    languages: new Map([['src/tool.cjs', 'javascript'], ['src/Card.vue', 'vue']]),
    inputs: {},
    options: {},
    runtime,
  };
  const result = await analyzer.run(ctx);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.values['src/tool.cjs'], { complexity: 2, logic_complexity: 2, max_cx_per_fn: 2, long_method: 0 });
  assert.deepEqual(result.values['src/Card.vue'], { complexity: 5, logic_complexity: 3, max_cx_per_fn: 5, long_method: 1 });
  assert.ok(runtime.calls.some((call) => call.includes('-l javascript')), 'javascript requested from lizard');
  assert.ok(runtime.calls.some((call) => call.includes('-l vue')), 'vue requested from lizard');
});

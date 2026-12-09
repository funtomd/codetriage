// own/lizard behaviour: the four complexity fields from the lizard CSV, presented
// and absent states, and the long_method / max rules. Driven by a fake runtime, no
// network.

import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import analyzer from '../../src/adapters/lizard/index.js';
import { createRuntime } from '../../src/core/runtime.js';
import { walk } from '../../src/core/files.js';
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

// A numeric 0 may only mean "parsed, genuinely zero": lizard's readers own different
// extensions, and a file no reader owns must come back null with a warning.
test('.tsx and .jsx are asked of the tsx reader, .mts/.cts travel as explicit paths', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true });
  const ctx = {
    root: '.',
    files: ['src/Comp.tsx', 'src/Widget.jsx', 'src/util.mts', 'src/util.cts', 'src/plain.ts'],
    languages: new Map(),
    inputs: {},
    options: {},
    runtime,
  };
  await analyzer.run(ctx);
  const tsx = runtime.calls.find((call) => call.includes('-l tsx'));
  const ts = runtime.calls.find((call) => call.includes('-l typescript'));
  assert.ok(tsx, 'the tsx reader was run');
  assert.match(tsx, /-l tsx src$/, 'the tsx reader gets the directory');
  assert.ok(ts, 'the typescript reader was run');
  assert.match(ts, /src\/util\.mts/, 'mts is named explicitly (no reader discovers it)');
  assert.match(ts, /src\/util\.cts/, 'cts is named explicitly too');
  assert.ok(!runtime.calls.some((call) => call.includes('-l typescript') && /src\/Comp\.tsx|src\/Widget\.jsx/.test(call)), 'jsx never goes to the typescript reader');
});

test('a file no lizard reader owns is null with one warning, never a zero', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true });
  const ctx = {
    root: '.',
    files: ['src/a.ts', 'docs/notes.foo', 'docs/notes.bar'],
    languages: new Map(),
    inputs: {},
    options: {},
    runtime,
  };
  const result = await analyzer.run(ctx);
  assert.equal(result.status, 'ok');
  assert.ok(!('docs/notes.foo' in result.values), 'an unreadable file carries no value, so the field stays null');
  assert.ok(!('docs/notes.bar' in result.values));
  assert.equal(result.warnings.length, 1, 'exactly one warning');
  assert.match(result.warnings[0], /2 files were not measured/);
  assert.match(result.warnings[0], /\.foo/);
  assert.match(result.warnings[0], /\.bar/);
  assert.match(result.warnings[0], /never zero/);
});

test('the real reader measures .tsx, .jsx, .mts and a plain .ts over the fixture', async (t) => {
  const runtime = createRuntime();
  const root = fileURLToPath(new URL('../fixtures/lizard-scope', import.meta.url));
  const files = [...walk(runtime, root).map((file) => file.path), 'notes.foo'];
  const result = await analyzer.run({ root, files, languages: new Map(), inputs: {}, options: {}, runtime });
  if (result.status === 'unavailable') {
    t.skip('lizard is not installed on this machine');
    return;
  }
  assert.equal(result.status, 'ok', JSON.stringify(result.warnings));
  assert.equal(result.values['Comp.tsx'].complexity, 5, 'CogC of the component');
  assert.equal(result.values['Comp.tsx'].logic_complexity, 5, 'CCN of the component');
  assert.ok(result.values['Widget.jsx'].logic_complexity >= 2, 'a .jsx branch is measured');
  assert.equal(result.values['util.mts'].logic_complexity, 1, '.mts is parsed, and its CCN is 1');
  assert.ok(result.values['plain.ts'].logic_complexity >= 2);
  assert.ok(!('notes.foo' in result.values), 'the unreadable extension is null');
  assert.ok(result.warnings.some((warning) => /\.foo/.test(warning)), 'and it is named');
});

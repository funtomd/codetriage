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
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, lizardRuns: { all: { status: 0, stdout: CSV } } });
  const result = await analyzer.run(context(runtime));
  assert.equal(result.status, 'ok');
  // a.ts: CogC 2+1=3, CCN 2+1=3, max 2, NLOC 37>10 and 6 not -> one long method
  assert.deepEqual(result.values['a.ts'], { complexity: 3, logic_complexity: 3, max_cx_per_fn: 2, long_method: 1 });
  // a measured file with no rows is a zero, not null
  assert.deepEqual(result.values['b.ts'], { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 });
  assert.deepEqual(result.values['c.py'], { complexity: 0, logic_complexity: 0, max_cx_per_fn: 0, long_method: 0 });
});

test('no Python interpreter is unavailable with the contract\'s interpreter-missing', async () => {
  const result = await analyzer.run(context(makeRuntime({ python: {} })));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'interpreter-missing');
  assert.deepEqual(result.values, {});
});

test('Python present but the lizard module missing is unavailable with binary-missing', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: false });
  const result = await analyzer.run(context(runtime));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'binary-missing');
  assert.ok(!runtime.calls.some((call) => call.includes('-Ecognitive')), 'lizard never parsed files');
});

test('migrations are out of the complexity scope (measured null, not zero)', async () => {
  const CSV = '50,4,200,1,50,"run@1-50@migrations/x.ts","migrations/x.ts","run","run( )",1,50,9';
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, lizardRuns: { all: { status: 0, stdout: CSV } } });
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

test('JavaScript (.cjs) and Vue files are measured through their own readers', async () => {
  const JS = '4,2,20,1,4,"run@1-4@src/tool.cjs","src/tool.cjs","run","run( )",1,4,2';
  const VUE = '12,3,60,0,12,"setup@1-12@src/Card.vue","src/Card.vue","setup","setup( )",1,12,5';
  const runtime = makeRuntime({
    python: { py: 0 },
    lizard: true,
    lizardRuns: { all: { status: 0, stdout: `${JS}\n${VUE}` } },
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
  assert.deepEqual(result.values['src/Card.vue'], { complexity: 3, logic_complexity: 5, max_cx_per_fn: 3, long_method: 1 });
  const run = runtime.calls.find((call) => call.includes('--csv') && !call.includes('probe.ts'));
  assert.ok(run.includes('src/tool.cjs') && run.includes('src/Card.vue'), 'both files are passed to lizard');
});

// A numeric 0 may only mean "parsed, genuinely zero". lizard picks its reader by
// extension, so .tsx/.jsx must reach it as they are (the tsx reader owns them) and
// .mts/.cts must reach it as a `.ts` copy — the C-like fallback does not even recognise
// an arrow function. Everything travels as an explicit path: a directory walk would let
// lizard's own discovery drop a byte-identical twin or a .gitignored file, and the
// pre-filled zero would stay behind as a lie.
test('every file travels as an explicit path, never a directory', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true });
  const ctx = {
    root: '.',
    files: ['src/Comp.tsx', 'src/Widget.jsx', 'src/plain.ts', 'src/App.vue', 'src/tool.cjs'],
    languages: new Map(),
    inputs: {},
    options: {},
    runtime,
  };
  await analyzer.run(ctx);
  const runs = runtime.calls.filter((call) => call.includes('--csv') && !call.includes('probe.ts'));
  assert.equal(runs.length, 1, `one measurement invocation:{runs.join(' | ')}`);
  assert.ok(!runs[0].includes('-l '), 'no -l: the reader comes from the extension');
  for (const file of ctx.files) assert.ok(runs[0].includes(file), `${file} is passed explicitly`);
  assert.ok(!/ src(\s|$)/.test(runs[0]), 'no bare directory argument');
});

test('a .mts with an arrow function is measured by the TypeScript reader, not the C fallback', async () => {
  const written = [];
  const runtime = makeRuntime({
    python: { py: 0 },
    lizard: true,
    readText: () => 'export const handler = (x: number) => { if (x) { return 1; } return 0; };',
    writeText: (target) => written.push(target),
    lizardRun: (args) => {
      const file = args[args.length - 1];
      // The TypeScript reader names the arrow; the C fallback would report `if`.
      return { status: 0, stdout: `2,2,20,1,2,"handler@1-1@${file}","${file}","handler","handler ( x )",1,1,1` };
    },
  });
  const result = await analyzer.run({ root: '.', files: ['src/arrow.mts'], languages: new Map(), inputs: {}, options: {}, runtime });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.values['src/arrow.mts'], { complexity: 2, logic_complexity: 1, max_cx_per_fn: 2, long_method: 0 });
  const copies = written.filter((target) => !String(target).endsWith('probe.ts'));
  assert.equal(copies.length, 1, 'the file was copied once');
  assert.match(String(copies[0]).replace(/\\/g, '/'), /\.ts$/, 'the copy carries a .ts name');
  const run = runtime.calls.find((call) => call.includes('--csv') && !call.includes('probe.ts'));
  assert.ok(run.includes(copies[0].replace(/\\/g, '/')) || run.includes(copies[0]), 'lizard was handed the copy');
  assert.ok(!run.includes('src/arrow.mts'), 'and never the extension no reader owns');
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

test('the real reader measures .tsx, .jsx, .mts (arrow included) and a plain .ts over the fixture', async (t) => {
  const runtime = createRuntime();
  const root = fileURLToPath(new URL('../fixtures/lizard-scope', import.meta.url));
  const files = [...walk(runtime, root).map((file) => file.path), 'notes.foo'];
  const result = await analyzer.run({ root, files, languages: new Map(), inputs: {}, options: {}, runtime });
  if (result.status === 'unavailable') {
    t.skip('lizard is not installed on this machine');
    return;
  }
  assert.equal(result.status, 'ok', JSON.stringify(result.warnings));
  // cyclomatic first, cognitive second: the contract's order, proved by pair.ts
  assert.equal(result.values['Comp.tsx'].complexity, 5, 'CCN of the component');
  assert.equal(result.values['Comp.tsx'].logic_complexity, 5, 'CogC of the component');
  assert.equal(result.values['Comp.tsx'].max_cx_per_fn, 5, 'the highest CCN of one function');
  assert.equal(result.values['Widget.jsx'].complexity, 2, 'a .jsx branch is measured');
  assert.equal(result.values['Widget.jsx'].logic_complexity, 1, 'one flat branch is cognitive 1');
  assert.equal(result.values['util.mts'].complexity, 1, '.mts is parsed, and its CCN is 1');
  assert.equal(result.values['util.mts'].logic_complexity, 0, 'and it has no branch, so cognitive 0 is real');
  assert.equal(result.values['arrow.mts'].complexity, 2, 'the arrow is read by the TypeScript reader');
  assert.equal(result.values['arrow.mts'].logic_complexity, 1);
  assert.equal(result.values['arrow.mts'].max_cx_per_fn, 2);
  assert.equal(result.values['pair.ts'].complexity, 4, 'three sequential branches: CCN 4');
  assert.equal(result.values['pair.ts'].logic_complexity, 3, 'and cognitive 3, so the two cannot be equal');
  assert.equal(result.values['pair.ts'].max_cx_per_fn, 4);
  assert.ok(!('notes.foo' in result.values), 'the unreadable extension is null');
  assert.ok(result.warnings.some((warning) => /\.foo/.test(warning)), 'and it is named');
});


test('a CSV without the cognitive column is bad-output, not silent zeros', async () => {
  // Eleven columns: an older lizard that predates the cognitive column.
  const OLD = '37,2,138,4,41,"calc@90-130@a.ts","a.ts","calc","calc( x , y )",90,130';
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, lizardRuns: { all: { status: 0, stdout: OLD } } });
  const result = await analyzer.run(context(runtime));
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'bad-output');
  assert.deepEqual(result.values, {}, 'no file is written as a measured zero');
  assert.match(result.warnings[0], /no row this adapter could read/);
});


test('a lizard without the cognitive column measures three fields and warns once (B4.1)', async () => {
  const CSV = [
    '4,2,20,1,4,"run@1-4@src/a.ts","src/a.ts","run","run( )",1,4,2',
    '12,3,60,0,12,"setup@1-12@src/b.ts","src/b.ts","setup","setup( )",1,12,5',
  ].join('\n');
  const runtime = makeRuntime({
    python: { py: 0 },
    lizard: true,
    cognitive: false,
    lizardVersion: '1.16.2',
    lizardRuns: { all: { status: 0, stdout: CSV } },
  });
  const result = await analyzer.run({
    root: '.',
    files: ['src/a.ts', 'src/b.ts'],
    languages: new Map(),
    inputs: {},
    options: {},
    runtime,
  });
  assert.equal(result.status, 'ok', 'an old lizard is not a failure');
  assert.equal(result.reason, null);
  // complexity, max_cx_per_fn and long_method come from the eleven-column CSV
  assert.deepEqual(result.values['src/a.ts'], { complexity: 2, logic_complexity: null, max_cx_per_fn: 2, long_method: 0 });
  assert.deepEqual(result.values['src/b.ts'], { complexity: 3, logic_complexity: null, max_cx_per_fn: 3, long_method: 1 });
  assert.equal(result.warnings.length, 1, `exactly one warning, got{JSON.stringify(result.warnings)}`);
  assert.match(result.warnings[0], /1\.16\.2/, 'the warning names the detected version');
  assert.match(result.warnings[0], /logic_complexity stays null/);
  assert.ok(!runtime.calls.some((call) => call.includes('-Ecognitive') && !call.includes('probe.ts')), 'the measurement run does not ask for the flag');
});

test('a copy reported in another shape still maps to its source; an unmatchable one stays null (B4.2)', async () => {
  const make = (reportedShape) => {
    const written = [];
    const runtime = makeRuntime({
      python: { py: 0 },
      lizard: true,
      readText: () => 'export const handler = (x: number) => { if (x) { return 1; } return 0; };',
      writeText: (target) => written.push(target),
      lizardRun: (args) => {
        const file = args[args.length - 1];
        const copy = written.find((target) => String(target) !== String(file) && !String(target).endsWith('probe.ts'));
        const reported = reportedShape(copy ?? file);
        return { status: 0, stdout: `2,2,20,1,2,"handler@1-1@${reported}","${reported}","handler","handler ( x )",1,1,1` };
      },
    });
    return { runtime, written };
  };

  // Absolute path in a different case: the basename match carries it.
  const upper = make((copy) => String(copy).replace(/\\/g, '/').toUpperCase());
  const mapped = await analyzer.run({ root: '.', files: ['src/arrow.mts'], languages: new Map(), inputs: {}, options: {}, runtime: upper.runtime });
  assert.equal(mapped.status, 'ok');
  assert.ok('src/arrow.mts' in mapped.values, 'a differently shaped copy path still maps to the source');
  assert.equal(mapped.values['src/arrow.mts'].complexity, 2);

  // A path nothing can attribute: the source keeps no value at all, never a zero.
  const foreign = make(() => 'elsewhere/unrelated-copy.ts');
  const lost = await analyzer.run({ root: '.', files: ['src/arrow.mts'], languages: new Map(), inputs: {}, options: {}, runtime: foreign.runtime });
  assert.equal(lost.status, 'ok');
  assert.ok(!('src/arrow.mts' in lost.values), 'an unmatched copy is null, not 0');
  assert.ok(lost.warnings.some((warning) => /could not be matched back/.test(warning)), JSON.stringify(lost.warnings));
});


test('a real file named like a copy keeps its own numbers, not the copy\'s (deep gate blocker)', async () => {
  // `src/f1.ts` is a legitimate candidate; the `.mts` copy is also called `f1.ts` in the
  // temp directory. A basename-first match would attribute the copy's row to `src/f1.ts`
  // and leave the real file at zero.
  const written = [];
  const runtime = makeRuntime({
    python: { py: 0 },
    lizard: true,
    readText: () => 'export const handler = (x: number) => { if (x) { return 1; } return 0; };',
    writeText: (target) => written.push(target),
    lizardRun: (args) => {
      const row = (reported, ccn) => `3,${ccn},20,1,3,"f@1-3@${reported}","${reported}","f","f( )",1,3,1`;
      const targets = args.slice(args.indexOf('--csv') + 1);
      const lines = [];
      for (const target of targets) {
        const file = String(target).replace(/\\/g, '/');
        // the replica of the repository file is reported by its own path, the temp copy by
        // its bare basename — the exact shape that used to hijack `src/f1.ts`
        lines.push(file.startsWith('src/') ? row(file, 7) : row(file.slice(file.lastIndexOf('/') + 1), 4));
      }
      return { status: 0, stdout: lines.join('\n') };
    },
  });
  const result = await analyzer.run({
    root: '/repo',
    files: ['src/f1.ts', 'src/a.mts'],
    languages: new Map(),
    inputs: {},
    options: {},
    runtime,
  });
  assert.equal(result.status, 'ok', JSON.stringify(result.warnings));
  assert.equal(result.values['src/f1.ts'].complexity, 7, 'the real file keeps its own row');
  assert.equal(result.values['src/a.mts'].complexity, 4, 'the bare copy basename maps to the .mts source');
  assert.equal(result.values['src/a.mts'].logic_complexity, 1);
});

// The typed reports that replace the SQL surface: the files filters (a range over a
// measured metric, never over a null), the group roll-up (the same folder fold the graph
// page draws), and the five pointed problem lists with their true totals. Every argument
// is validated where it is read, so an agent learns the surface instead of guessing.

import test from 'node:test';
import assert from 'node:assert/strict';

import { handleLine } from '../src/consumers/mcp.js';
import { render } from '../src/consumers/graph-html.js';
import { enrichCycleGroup } from '../src/core/graph.js';
import { sampleSlice } from './fixtures/slice-sample.js';

function report(args, slice = sampleSlice) {
  return handleLine(slice, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: args } }));
}

function payloadOf(args, slice = sampleSlice) {
  const frame = report(args, slice);
  assert.equal(frame.error, undefined, `report ${args.report} answers: ${frame.error?.message}`);
  return JSON.parse(frame.result.content[0].text);
}

function refusal(args, slice = sampleSlice) {
  const frame = report(args, slice);
  assert.equal(frame.error?.code, -32602, `${args.report} is refused as a usage error`);
  return frame.error.message;
}

// The page's own fold, read back from the document it renders: the aggregation report and
// the levels must agree, so the test reads the page rather than a second copy of the rule.
function pageFold(slice) {
  const match = render(slice).match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'the page carries its data block');
  const data = JSON.parse(match[1]);
  const at = (path) => data.files.findIndex((row) => row[0] === path);
  return {
    area: (path) => data.areas[data.fileArea[at(path)]],
    module: (path) => data.modules[data.fileModule[at(path)]],
  };
}

const filesOf = (...paths) =>
  paths.map((path) => ({
    path,
    language: 'typescript',
    loc: 100,
    rloc: 90,
    dup_lines: null,
    in_cycle: null,
    complexity: null,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
  }));

test('a metric range keeps only rows whose value was measured, and a null is never a zero', () => {
  // src/a.ts dup_lines 10, src/b.ts 0, src/c.py null: the zero is inside a range that
  // starts at 0, the null is not inside any range.
  const fromZero = payloadOf({ report: 'files', metric: 'dup_lines', min: 0 });
  assert.deepEqual(fromZero.files.map((file) => file.path).sort(), ['src/a.ts', 'src/b.ts'], 'the measured zero counts, the null does not');
  assert.equal(fromZero.min, 0, 'the answer echoes the filter it applied');
  assert.equal(fromZero.max, null);
  assert.equal(fromZero.in_cycle, null);

  const atLeastOne = payloadOf({ report: 'files', metric: 'dup_lines', min: 1 });
  assert.deepEqual(atLeastOne.files.map((file) => file.path), ['src/a.ts']);

  const atMostFive = payloadOf({ report: 'files', metric: 'dup_lines', max: 5 });
  assert.deepEqual(atMostFive.files.map((file) => file.path), ['src/b.ts'], 'the null is excluded, not counted as zero');
});

test('in_cycle keeps the rows that are, or are not, in a cycle', () => {
  const outside = payloadOf({ report: 'files', in_cycle: false });
  assert.deepEqual(outside.files.map((file) => file.path), ['src/b.ts'], 'a null in_cycle matches neither side');
  assert.equal(outside.in_cycle, false);
  const inside = payloadOf({ report: 'files', in_cycle: true });
  assert.deepEqual(inside.files.map((file) => file.path), ['src/a.ts']);
});

test('a range without a metric is refused instead of guessing which field it meant', () => {
  assert.match(refusal({ report: 'files', min: 3 }), /min and max need a metric/);
  assert.match(refusal({ report: 'files', max: 3 }), /min and max need a metric/);
  assert.match(refusal({ report: 'files', metric: 'rloc', min: 'many' }), /min must be an integer/);
  assert.match(refusal({ report: 'files', in_cycle: 'yes' }), /in_cycle must be true or false/);
});

test('group folds a module to its three-segment path, the same fold the graph page draws', () => {
  const edges = [
    ['src/modules/kanji/a.ts', 'src/modules/kanji/b.ts'],
    ['src/modules/kanji/b.ts', 'src/core/util.ts'],
  ];
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/modules/kanji/a.ts', 'src/modules/kanji/b.ts', 'src/core/util.ts'),
    edges,
    cycles: [],
    clones: [],
  };
  const page = pageFold(slice);

  const modules = payloadOf({ report: 'group', by: 'module' }, slice);
  assert.deepEqual(modules.groups.map((group) => group.key).sort(), ['src/core', 'src/modules/kanji']);
  for (const group of modules.groups) {
    const member = group.key === 'src/modules/kanji' ? 'src/modules/kanji/a.ts' : 'src/core/util.ts';
    assert.equal(page.module(member), group.key, 'the page folds the same file to the same module');
  }

  const areas = payloadOf({ report: 'group', by: 'area' }, slice);
  assert.deepEqual(areas.groups.map((group) => group.key).sort(), ['src/core', 'src/modules']);
  assert.equal(page.area('src/modules/kanji/a.ts'), areas.groups.find((group) => group.key === 'src/modules').key);
});

// Two folders called `modules/foo` under different parents are two modules: a monorepo's
// apps/modules/<x> and libs/modules/<x> must not collapse into one group.
test('two same-named modules folders stay two groups', () => {
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/modules/foo/d.ts', 'lib/modules/foo/e.ts'),
    edges: [],
    cycles: [],
    clones: [],
  };
  slice.files[0].rloc = 0;
  slice.files[1].rloc = 3;

  const modules = payloadOf({ report: 'group', by: 'module', metric: 'files' }, slice);
  assert.deepEqual(modules.groups.map((group) => [group.key, group.files, group.rloc]), [
    ['lib/modules/foo', 1, 3],
    ['src/modules/foo', 1, 0],
  ]);
  assert.equal(modules.total, 2, 'the total counts both modules');
});

test('a group sums what it measured, counts its files, and sorts by the requested metric', () => {
  const byArea = payloadOf({ report: 'group', by: 'area' });
  assert.equal(byArea.total, 1, 'every sample file sits under src');
  const [group] = byArea.groups;
  assert.deepEqual(group, { key: 'src', files: 3, loc: 450, rloc: 410, dup_lines: 10, complexity: null, logic_complexity: null }, 'a field nobody measured stays null, and the null dup_lines is not a zero');

  const byLanguage = payloadOf({ report: 'group', by: 'language', metric: 'files' });
  assert.deepEqual(byLanguage.groups.map((entry) => [entry.key, entry.files]), [['typescript', 2], ['python', 1]]);
  assert.equal(byLanguage.path, null, 'the whole repository is null, as scope is in summary');
});

test('group and problems refuse an unknown by, kind or metric', () => {
  assert.match(refusal({ report: 'group' }), /report=group needs a by/);
  assert.match(refusal({ report: 'group', by: 'folder' }), /unknown by: folder/);
  assert.match(refusal({ report: 'group', by: 'area', metric: 'in_cycle' }), /unknown metric for report=group: in_cycle/);
  assert.match(refusal({ report: 'problems' }), /report=problems needs a kind/);
  assert.match(refusal({ report: 'problems', kind: 'smell' }), /unknown kind: smell/);
  assert.match(refusal({ report: 'group', by: 'area', n: 500 }), /n must be an integer in 1\.\.200/);
  assert.match(refusal({ report: 'problems', kind: 'unmeasured', by: 'area' }), /by applies to report=group/);
  assert.match(refusal({ report: 'summary', min: 1 }), /min, max and in_cycle apply to report=files/);
});

test('problems of each kind answers the true total and truncates the list to n', () => {
  const files = [
    ...filesOf('src/long1.ts', 'src/long2.ts', 'src/long3.ts').map((file) => ({ ...file, long_method: 3 })),
    { ...filesOf('src/partial.ts')[0], long_method: 2, dup_lines: 40 },
  ];
  const slice = {
    schema: 'metrics/v1',
    files,
    edges: [],
    cycles: [],
    clones: [
      { a: { path: 'src/partial.ts', start: 1, end: 20 }, b: { path: 'src/long1.ts', start: 2, end: 21 }, lines: 20, tokens: 90 },
      { a: { path: 'src/partial.ts', start: 40, end: 50 }, b: { path: 'src/long2.ts', start: 5, end: 15 }, lines: 11, tokens: 50 },
    ],
  };

  const longMethods = payloadOf({ report: 'problems', kind: 'long_method', n: 2 }, slice);
  assert.equal(longMethods.total, 4, 'the total is the whole matching set, not the returned count');
  assert.equal(longMethods.files.length, 2, 'the list is truncated to n');
  assert.deepEqual(longMethods.files.map((file) => file.long_method), [3, 3]);

  const hotspots = payloadOf({ report: 'problems', kind: 'duplicate_hotspot', n: 2 }, slice);
  assert.equal(hotspots.total, 1, 'only a measured dup_lines matches');
  assert.deepEqual(hotspots.files[0], { path: 'src/partial.ts', dup_lines: 40, clone_pairs: 2 });

  const unmeasured = payloadOf({ report: 'problems', kind: 'unmeasured', n: 2 }, sampleSlice);
  assert.equal(unmeasured.total, 3, 'every sample row has at least one unmeasured field');
  assert.equal(unmeasured.files.length, 2);
  assert.equal(unmeasured.missing.in_cycle, 1, 'the count per field is over the whole matching set');
  assert.equal(unmeasured.missing.complexity, 3);
  assert.deepEqual(unmeasured.files[0].missing.includes('dup_lines'), true);
});

test('a duplicate hotspot carries duplicated lines: a measured zero and an unmeasured row are not hotspots', () => {
  const files = [
    { ...filesOf('src/zero.ts')[0], dup_lines: 0 },
    { ...filesOf('src/absent.ts')[0], dup_lines: null },
    { ...filesOf('src/dup.ts')[0], dup_lines: 10 },
  ];
  const slice = { schema: 'metrics/v1', files, edges: [], cycles: [], clones: [] };

  const hotspots = payloadOf({ report: 'problems', kind: 'duplicate_hotspot' }, slice);
  assert.equal(hotspots.total, 1, 'the total counts exactly the rows the list keeps');
  assert.deepEqual(hotspots.files.map((file) => file.path), ['src/dup.ts'], 'only the file carrying duplicated lines');
});

test('cycle_member names the group and its size', () => {
  const slice = {
    ...sampleSlice,
    files: sampleSlice.files.map((file) => ({ ...file })),
    cycles: [enrichCycleGroup('module', ['src/a.ts', 'src/b.ts'], sampleSlice.edges)],
  };
  const payload = payloadOf({ report: 'problems', kind: 'cycle_member' }, slice);
  assert.equal(payload.total, 1, 'only src/a.ts carries in_cycle true in the sample');
  assert.equal(payload.files[0].path, 'src/a.ts');
  assert.deepEqual(payload.files[0].cycle, { id: slice.cycles[0].id, size: 2 });
});

test('every problem list narrows to a prefix and echoes it', () => {
  const payload = payloadOf({ report: 'problems', kind: 'unmeasured', path: 'src/c.py' });
  assert.equal(payload.path, 'src/c.py');
  assert.equal(payload.total, 1);
  assert.deepEqual(payload.files.map((file) => file.path), ['src/c.py']);
});

// The orphan list is the files nobody imports, read from the slice's own edges. Zero
// importers is a candidate for dead code, never proof, so the answer carries the count
// and not a verdict.
test('orphan names the files nobody imports', () => {
  const payload = payloadOf({ report: 'problems', kind: 'orphan' });
  assert.deepEqual(payload.files, [{ path: 'src/c.py', importedBy: 0, testOnly: false }], 'src/a.ts and src/b.ts import each other');
  assert.equal(payload.total, 1, 'the total counts the zero-importer rows');
  assert.deepEqual(payload.testOnly, { total: 0, files: [] }, 'nothing is imported from tests alone in the sample');
});

test('a tests-only importer is not an orphan, and neither is a src importer', () => {
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/dead.ts', 'src/only.ts', 'src/used.ts'),
    edges: [
      ['test/x.spec.ts', 'src/only.ts'],
      ['src/consumer.ts', 'src/used.ts'],
    ],
    cycles: [],
    clones: [],
  };

  const payload = payloadOf({ report: 'problems', kind: 'orphan' }, slice);
  assert.deepEqual(payload.files.map((file) => [file.path, file.importedBy, file.testOnly]), [['src/dead.ts', 0, false]]);
  assert.equal(payload.total, 1, 'a file the tests import is not an orphan');
  assert.deepEqual(payload.testOnly.files.map((file) => [file.path, file.importedBy, file.testOnly]), [['src/only.ts', 1, true]], 'the tests-only list names it instead');
  assert.equal(payload.testOnly.total, 1);
});

test('the orphan total stays honest past n', () => {
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/d1.ts', 'src/d2.ts', 'src/d3.ts', 'src/d4.ts', 'src/d5.ts'),
    edges: [],
    cycles: [],
    clones: [],
  };
  const payload = payloadOf({ report: 'problems', kind: 'orphan', n: 2 }, slice);
  assert.equal(payload.total, 5, 'five files, two returned');
  assert.deepEqual(payload.files.map((file) => file.path), ['src/d1.ts', 'src/d2.ts']);
});

// The dominant TypeScript conventions, not only the `test/` folder and the `.spec.` suffix:
// a file imported from `tests/`, from a `*.test.*` suite or from `e2e/` is tests-only too.
test('tests/, *.test.* and e2e/ importers are test paths', () => {
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/from-tests.ts', 'src/from-dot-test.ts', 'src/from-e2e.ts', 'src/prod.ts'),
    edges: [
      ['tests/x.ts', 'src/from-tests.ts'],
      ['y.test.ts', 'src/from-dot-test.ts'],
      ['e2e/z.ts', 'src/from-e2e.ts'],
      ['src/main.ts', 'src/prod.ts'],
    ],
    cycles: [],
    clones: [],
  };

  const payload = payloadOf({ report: 'problems', kind: 'orphan' }, slice);
  assert.equal(payload.total, 0, 'a file the tests import is not a production orphan');
  assert.equal(payload.testOnly.total, 3);
  assert.deepEqual(payload.testOnly.files.map((file) => file.path), ['src/from-dot-test.ts', 'src/from-e2e.ts', 'src/from-tests.ts']);
  assert.equal(payload.testOnly.files.every((file) => file.testOnly === true), true);
  assert.equal(payload.files.concat(payload.testOnly.files).some((file) => file.path === 'src/prod.ts'), false, 'a src importer makes it neither');
});

// The orphan list asks who else imports the file, so a self-import is not an importer there.
// graphOf, which `deps` answers with, still counts it: the two questions differ by design.
test('a file that imports only itself is an orphan, and deps still counts the self-import', () => {
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/a.ts', 'src/b.ts', 'src/c.ts'),
    edges: [
      ['src/a.ts', 'src/a.ts'],
      ['src/b.ts', 'src/c.ts'],
    ],
    cycles: [],
    clones: [],
  };

  const payload = payloadOf({ report: 'problems', kind: 'orphan' }, slice);
  assert.deepEqual(payload.files.map((file) => [file.path, file.importedBy]), [['src/a.ts', 0], ['src/b.ts', 0]], 'src/c.ts is imported by b.ts');
  assert.equal(payload.total, 2);

  const deps = payloadOf({ report: 'deps', path: 'src/a.ts' }, slice);
  assert.equal(deps.importedByTotal, 1, 'deps keeps the self-import it has always shown');
});

// `path` narrows the orphan kind like every other report: the orphan under src/a/ is listed
// when that subtree is asked for, and src/b/ is a different question with nothing to list.
test('path narrows the orphan kind to one subtree', () => {
  const slice = {
    schema: 'metrics/v1',
    files: filesOf('src/a/dead.ts', 'src/b/main.ts', 'src/b/used.ts'),
    edges: [
      ['src/b/main.ts', 'src/b/used.ts'],
      ['src/b/used.ts', 'src/b/main.ts'],
    ],
    cycles: [],
    clones: [],
  };

  const narrowed = payloadOf({ report: 'problems', kind: 'orphan', path: 'src/a' }, slice);
  assert.equal(narrowed.path, 'src/a');
  assert.equal(narrowed.total, 1);
  assert.deepEqual(narrowed.files.map((file) => file.path), ['src/a/dead.ts']);

  const whole = payloadOf({ report: 'problems', kind: 'orphan' }, slice);
  assert.equal(whole.path, null);
  assert.deepEqual(whole.files.map((file) => file.path), ['src/a/dead.ts'], 'src/b/ files import each other');

  const other = payloadOf({ report: 'problems', kind: 'orphan', path: 'src/b' }, slice);
  assert.equal(other.total, 0, 'src/b/ is considered and holds no orphan');
});

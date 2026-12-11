// report.md: the ready-made tables the slice command writes beside the artifacts. Five
// sections, a missing metric as `—`, a hard size budget on a real-sized slice, and two
// renders of one slice byte-identical.

import test from 'node:test';
import assert from 'node:assert/strict';

import { renderReport } from '../src/consumers/report-md.js';
import { handleLine } from '../src/consumers/mcp.js';
import { sampleSlice } from './fixtures/slice-sample.js';

// A slice the size of the large pilot (3 090 files), spread over areas, with cycles,
// clone pairs and every complexity field measured, so the budget is measured on the real
// shape rather than on three rows.
function bigSlice(count = 3000) {
  const files = Array.from({ length: count }, (_, index) => ({
    path: `src/area-${index % 12}/sub-${index % 7}/file-${index}.ts`,
    language: ['typescript', 'javascript', 'python', 'vue'][index % 4],
    loc: 40 + (index % 300),
    rloc: 30 + (index % 250),
    complexity: index % 40,
    logic_complexity: index % 60,
    max_cx_per_fn: index % 15,
    long_method: index % 5,
    in_cycle: index % 97 === 0,
    dup_lines: index % 120,
  }));
  const edges = files.slice(0, 40).map((file, index) => [file.path, files[(index + 1) % 40].path]);
  const clones = files.slice(0, 50).map((file, index) => ({
    a: { path: file.path, start: 1, end: 20 },
    b: { path: files[(index + 1) % files.length].path, start: 3, end: 22 },
    lines: 20,
    tokens: 90,
  }));
  return {
    schema: 'metrics/v1',
    files,
    edges,
    clones,
    cycles: [{ id: 'cycle-0123456789ab', kind: 'module', members: files.slice(0, 40).map((file) => file.path), edges: [], cuts: null, note: 'cuts not computed' }],
    meta: { analyzers: [], warnings: [], counts: {} },
  };
}

test('report.md carries all five sections and the cycle the cycles report already computed', () => {
  const text = renderReport(sampleSlice);
  for (const heading of ['## Counts', '## Top 5', '## Areas', '## Cycles', '## Duplicate hotspots']) {
    assert.ok(text.includes(heading), `the section ${heading} is there`);
  }
  assert.match(text, /cycle-3939d3bbec8e/, 'the deterministic cycle id, as report=cycles answers it');
  assert.match(text, /2 pieces, largest 1/, 'the best cut and its effect');
  assert.match(text, /\| src\/a\.ts \| 10 \| 1 \|/, 'the duplicate hotspot names its clone partner count');
  assert.match(text, /\| src \| 3 \| 410 \| 10 \| 1 \|/, 'the area row counts files, rloc, duplication and cycles');
});

// The area keys the Areas table prints, in the order it prints them.
function areaKeysOf(text) {
  const table = text.split('## Areas\n\n')[1].split('\n\n')[0].trim().split('\n');
  return table.slice(2).map((line) => line.split('|')[1].trim());
}

test('report.md folds areas on the same two segments report=group answers', () => {
  const files = ['src/modules/kanji/a.ts', 'src/modules/kanji/b.ts', 'src/core/util.ts', 'src/deep/nested/x.ts'].map((path) => ({
    path,
    language: 'typescript',
    loc: 10,
    rloc: 8,
    dup_lines: null,
    in_cycle: false,
    complexity: null,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
  }));
  const slice = { schema: 'metrics/v1', files, edges: [], cycles: [], clones: [] };

  const mdAreas = areaKeysOf(renderReport(slice));
  const grouped = JSON.parse(
    handleLine(slice, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: { report: 'group', by: 'area' } } })).result.content[0].text,
  ).groups.map((group) => group.key);

  assert.deepEqual(mdAreas, ['src/core', 'src/deep', 'src/modules'], 'src/modules/* is one area, folded on two segments');
  assert.deepEqual(mdAreas, grouped.sort(), 'the two artefacts of one run agree about area');
});

test('report.md prints a missing metric as a dash, never zero', () => {
  const text = renderReport(sampleSlice);
  assert.ok(text.includes('| — | — |'), 'a metric nobody measured answers a dash row');
  assert.match(text, /\| complexity \| 3 \|/, 'the count of unmeasured files is a real number');
});

test('report.md is deterministic and stays under 60 KB on a 3 000-file slice', () => {
  const slice = bigSlice();
  const first = renderReport(slice);
  assert.equal(first, renderReport(slice), 'two renders of one slice are identical');
  assert.ok(Buffer.byteLength(first, 'utf8') <= 60 * 1024, `the report is ${Buffer.byteLength(first, 'utf8')} bytes`);
  for (const heading of ['## Counts', '## Top 5', '## Areas', '## Cycles', '## Duplicate hotspots']) {
    assert.ok(first.includes(heading), `the section ${heading} is there`);
  }
});

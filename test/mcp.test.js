// Requirement 8: one MCP tool named `codetriage`, chosen by its required `report` argument
// (files, file, cycles, duplicates, summary), the four protocol methods and the notification,
// every argument validated, an error frame for a malformed line / unknown method / unknown
// tool / unknown report / missing path / unknown file, and survival of a bad frame. The
// server is driven over a pair of in-memory streams, i.e. the real frame path.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

import { handleLine, serve } from '../src/consumers/mcp.js';
import { toNdjson } from '../src/core/serialise.js';
import { sampleSlice } from './fixtures/slice-sample.js';

const REPORTS = ['files', 'file', 'cycles', 'duplicates', 'summary', 'all'];

function call(message) {
  return handleLine(sampleSlice, JSON.stringify(message));
}

function report(args, slice = sampleSlice) {
  return handleLine(slice, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: args } }));
}

function payloadOf(frame) {
  assert.equal(frame.result.isError, false);
  return JSON.parse(frame.result.content[0].text);
}

test('initialize answers the protocol version, tools capability and server info', () => {
  const frame = call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(frame.result.protocolVersion, '2025-06-18');
  assert.deepEqual(frame.result.capabilities, { tools: {} });
  assert.equal(frame.result.serverInfo.name, 'codetriage');
});

test('the initialized notification gets no answer', () => {
  assert.equal(call({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('tools/list returns exactly one tool named codetriage with the report argument', () => {
  const frame = call({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(frame.result.tools.length, 1);
  const [tool] = frame.result.tools;
  assert.equal(tool.name, 'codetriage');
  assert.ok(tool.description);
  assert.match(tool.description, /KB/, 'the description states the measured export size');
  assert.match(tool.description, /\ball\b/, 'and names the export report');
  assert.equal(tool.inputSchema.type, 'object');
  assert.deepEqual(tool.inputSchema.required, ['report']);
  assert.deepEqual(tool.inputSchema.properties.report.enum, REPORTS);
  assert.equal(tool.inputSchema.properties.n.minimum, 1);
  assert.equal(tool.inputSchema.properties.n.maximum, 1000);
});

test('report=files ranks with the requested metric and count, wrapped with its name', () => {
  const payload = payloadOf(report({ report: 'files', metric: 'score', n: 2 }));
  assert.equal(payload.report, 'files');
  assert.equal(payload.metric, 'score');
  assert.equal(payload.n, 2);
  assert.ok(payload.files.length <= 2);
  assert.ok(payload.weights);
  assert.equal(payload.total, 3);
  assert.ok(typeof payload.files[0].score === 'number');
});

test('report=cycles returns the groups', () => {
  const payload = payloadOf(report({ report: 'cycles' }));
  assert.equal(payload.report, 'cycles');
  assert.equal(payload.total, 1);
  assert.deepEqual(payload.groups[0].members, ['src/a.ts', 'src/b.ts']);
});

test('report=duplicates returns the pairs with line ranges', () => {
  const payload = payloadOf(report({ report: 'duplicates' }));
  assert.equal(payload.report, 'duplicates');
  assert.equal(payload.total, 1);
  assert.deepEqual(payload.pairs[0].a, { path: 'src/a.ts', start: 1, end: 10 });
  assert.deepEqual(payload.pairs[0].b, { path: 'src/b.ts', start: 5, end: 14 });
});

test('report=file answers the record, score, rank, cycle and measured flags', () => {
  const payload = payloadOf(report({ report: 'file', path: 'src/a.ts' }));
  assert.equal(payload.report, 'file');
  assert.equal(payload.path, 'src/a.ts');
  assert.deepEqual(payload.record, {
    complexity: null,
    dup_lines: 10,
    in_cycle: true,
    language: 'typescript',
    loc: 100,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
    path: 'src/a.ts',
    rloc: 90,
    v: 1,
  });
  assert.ok(typeof payload.score === 'number' && payload.score > 0);
  assert.deepEqual(payload.rank, { position: 1, of: 3 });
  assert.deepEqual(payload.cycle, { kind: 'module', members: ['src/a.ts', 'src/b.ts'] });
  assert.deepEqual(payload.measured, {
    loc: true,
    rloc: true,
    dup_lines: true,
    in_cycle: true,
    complexity: false,
    logic_complexity: false,
    max_cx_per_fn: false,
    long_method: false,
  }, 'a null field is reported as unmeasured, so the agent never reads it as zero');
});

test('report=file on a file with no cycle answers cycle null and in_cycle unmeasured', () => {
  const payload = payloadOf(report({ report: 'file', path: 'src/c.py' }));
  assert.equal(payload.cycle, null);
  assert.equal(payload.record.in_cycle, null);
  assert.equal(payload.measured.in_cycle, false);
});

test('report=file keeps a migrations record null instead of zero', () => {
  const withMigration = {
    ...sampleSlice,
    files: [
      ...sampleSlice.files,
      { path: 'migrations/001.ts', language: 'typescript', loc: 20, rloc: 18, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: false, dup_lines: 0 },
    ],
  };
  const payload = payloadOf(report({ report: 'file', path: 'migrations/001.ts' }, withMigration));
  assert.equal(payload.record.complexity, null);
  assert.equal(payload.measured.complexity, false, 'unmeasured, not a measured zero');
  assert.equal(payload.measured.loc, true);
});

test('report=all returns every row as metrics.ndjson writes it, with no score', () => {
  const payload = payloadOf(report({ report: 'all' }));
  assert.equal(payload.report, 'all');
  assert.equal(payload.total, 3);
  assert.equal(payload.rows.length, 3);
  // the same bytes the NDJSON writer produces for the same slice
  const lines = toNdjson(sampleSlice).trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(payload.rows, lines);
  for (const row of payload.rows) {
    assert.equal(row.v, 1);
    assert.equal('score' in row, false, 'no computed score in an export row');
  }
});

test('report=all filters by a path prefix', () => {
  const payload = payloadOf(report({ report: 'all', path: 'src' }));
  assert.equal(payload.total, 3);
  const python = payloadOf(report({ report: 'all', path: 'src/c.py' }));
  assert.deepEqual(python.rows.map((row) => row.path), ['src/c.py'], 'a file path works as a prefix');
});
test('report=summary answers counts, sums, cycles, clones and the analyzer table', () => {
  const payload = payloadOf(report({ report: 'summary' }));
  assert.equal(payload.report, 'summary');
  assert.equal(payload.files, 3);
  assert.deepEqual(payload.by_language, { typescript: 2, python: 1 });
  assert.equal(payload.loc, 450);
  assert.equal(payload.rloc, 410);
  assert.equal(payload.cycles, 1);
  assert.equal(payload.clones, 1);
  assert.deepEqual(payload.analyzers, [
    { id: 'own/lines', status: 'ok', reason: null },
    { id: 'own/cycles', status: 'ok', reason: null },
  ]);
  assert.equal(payload.unmeasured_files.complexity, 3);
  assert.equal(payload.unmeasured_files.loc, undefined, 'a measured field is not listed');
});

test('an unknown report names the valid report values', () => {
  const frame = report({ report: 'nope' });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown report: nope/);
  for (const value of REPORTS) assert.ok(frame.error.message.includes(value), `names ${value}`);
  assert.equal(report({}).error.code, -32602, 'a missing report is invalid params too');
});

test('report=file without a path names the valid report values', () => {
  const frame = report({ report: 'file' });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /needs a path/);
  for (const value of REPORTS) assert.ok(frame.error.message.includes(value), `names ${value}`);
});

test('an unknown file path is a clear error with up to five closest paths', () => {
  const frame = report({ report: 'file', path: 'src/nope.ts' });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown file: src\/nope\.ts/);
  assert.ok(Array.isArray(frame.error.data.closest));
  assert.ok(frame.error.data.closest.length <= 5 && frame.error.data.closest.length > 0);
  assert.ok(frame.error.data.closest.includes('src/a.ts'), 'the nearest paths are offered, not silence');
});

test('an argument the chosen report does not read is refused', () => {
  const metric = report({ report: 'file', path: 'src/a.ts', metric: 'rloc' });
  assert.equal(metric.error.code, -32602);
  assert.match(metric.error.message, /metric and n apply to report=files/);
  const pathOnCycles = report({ report: 'cycles', path: 'src' });
  assert.equal(pathOnCycles.error.code, -32602);
  assert.match(pathOnCycles.error.message, /path does not apply/);
});

test('ping answers an empty object', () => {
  const frame = call({ jsonrpc: '2.0', id: 6, method: 'ping' });
  assert.deepEqual(frame.result, {});
});

test('an unknown method is -32601', () => {
  const frame = call({ jsonrpc: '2.0', id: 7, method: 'does/not/exist' });
  assert.equal(frame.error.code, -32601);
});

test('an unknown tool is -32601', () => {
  const frame = call({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'worst_files', arguments: {} } });
  assert.equal(frame.error.code, -32601);
});

test('an out-of-range count is -32602', () => {
  const frame = report({ report: 'files', n: 5000 });
  assert.equal(frame.error.code, -32602);
});

test('a malformed line is -32700 and the next frame is still answered', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let collected = '';
  output.on('data', (chunk) => {
    collected += chunk.toString('utf8');
  });
  const done = serve(sampleSlice, { input, output });
  input.write('not json\n');
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping' })}\n`);
  input.end();
  await done;

  const frames = collected.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.equal(frames.length, 2, 'exactly two frames, nothing else on the stream');
  assert.equal(frames[0].error.code, -32700);
  assert.deepEqual(frames[1].result, {});
});

// --- one normaliser for every report that reads `path` -------------------------------------
// The owner reported three symptoms on a live session: an absolute Windows path matched nothing,
// `.` matched one file, and summary refused the argument outright. Every form below is a case of
// that report, so each one is pinned here rather than in a happy-path.

const rooted = {
  ...sampleSlice,
  root: 'E:/repo',
  files: [
    ...sampleSlice.files,
    { path: 'app/DesktopSidebar.vue', language: 'vue', loc: 120, rloc: 100, complexity: 8, logic_complexity: 5, max_cx_per_fn: 3, long_method: 0, in_cycle: false, dup_lines: 4 },
    { path: 'app2/other.ts', language: 'typescript', loc: 10, rloc: 9, complexity: 1, logic_complexity: 1, max_cx_per_fn: 1, long_method: 0, in_cycle: false, dup_lines: 0 },
  ],
};

test('the root itself, an empty path and . all mean the whole repository', () => {
  const bare = payloadOf(report({ report: 'files', n: 100 }, rooted));
  for (const path of ['E:/repo', 'e:\\repo\\', 'E:/repo/', '', '.', './']) {
    const payload = payloadOf(report({ report: 'files', n: 100, path }, rooted));
    assert.equal(payload.total, bare.total, `path ${JSON.stringify(path)} is the whole repository`);
    assert.deepEqual(payload.files.map((file) => file.path), bare.files.map((file) => file.path));
  }
});

test('one subtree answers the same whichever way its prefix is spelled', () => {
  const expected = payloadOf(report({ report: 'files', n: 100, path: 'app' }, rooted));
  assert.equal(expected.total, 1, 'app holds one file, and app2/ is a sibling that the prefix does not match');
  assert.equal(expected.files[0].path, 'app/DesktopSidebar.vue');
  for (const path of ['app/', './app', 'app', 'E:/repo/app', 'E:\\repo\\app\\']) {
    const payload = payloadOf(report({ report: 'files', n: 100, path }, rooted));
    assert.equal(payload.total, 1, `path ${JSON.stringify(path)} is the same subtree`);
    assert.equal(payload.files[0].path, 'app/DesktopSidebar.vue');
  }
});

test('report=all and report=duplicates apply the same normaliser to their prefix', () => {
  const all = payloadOf(report({ report: 'all', path: 'E:/repo/src' }, rooted));
  assert.equal(all.total, 3);
  assert.ok(all.rows.every((row) => row.path.startsWith('src/')));
  const pairs = payloadOf(report({ report: 'duplicates', path: 'E:\\repo\\src\\' }, rooted));
  assert.equal(pairs.total, 1);
  assert.deepEqual(pairs.pairs[0].a.path, 'src/a.ts');
});

test('report=file resolves an absolute or a root-prefixed path to the same record', () => {
  const relative = payloadOf(report({ report: 'file', path: 'app/DesktopSidebar.vue' }, rooted));
  for (const path of ['E:/repo/app/DesktopSidebar.vue', 'E:\\repo\\app\\DesktopSidebar.vue', './app/DesktopSidebar.vue', 'app/DesktopSidebar.vue/']) {
    const payload = payloadOf(report({ report: 'file', path }, rooted));
    assert.equal(payload.path, 'app/DesktopSidebar.vue', `path ${path} names the same file`);
    assert.deepEqual(payload.record, relative.record);
    assert.deepEqual(payload.rank, relative.rank);
  }
});

test('report=summary accepts a path and says which subtree it counted', () => {
  const whole = payloadOf(report({ report: 'summary' }, rooted));
  assert.equal(whole.scope, null, 'no path is the whole repository');
  assert.equal(whole.files, 5);
  for (const path of ['E:/repo', 'E:\\repo\\', '.']) {
    const payload = payloadOf(report({ report: 'summary', path }, rooted));
    assert.deepEqual(payload, whole, `summary with ${JSON.stringify(path)} is summary with no path`);
  }
  const app = payloadOf(report({ report: 'summary', path: 'app' }, rooted));
  assert.equal(app.scope, 'app');
  assert.equal(app.files, 1);
  assert.ok(app.files < whole.files);
  assert.deepEqual(app.by_language, { vue: 1 });
  assert.equal(app.loc, 120);
  assert.equal(app.unmeasured_files.loc, undefined, 'the file under the prefix has a measured loc');
  assert.deepEqual(app.analyzers, whole.analyzers, 'the analyzer table is the slice, not the subtree');
  const absolute = payloadOf(report({ report: 'summary', path: 'E:/repo/app' }, rooted));
  assert.deepEqual(absolute, app, 'an absolute subtree answers what the relative one answers');
});

test('a path outside the root is a usage error that names the root', () => {
  for (const path of ['E:/elsewhere/x', 'F:\\repo\\app', '/abs/path', '../outside']) {
    const frame = report({ report: 'files', path }, rooted);
    assert.equal(frame.error.code, -32602, `path ${path} is refused`);
    assert.match(frame.error.message, /outside the repository root/);
    assert.ok(frame.error.message.includes('E:/repo'), `the message names the root: ${frame.error.message}`);
  }
});

test('cycles still refuses a path, and metric is still refused outside files', () => {
  assert.match(report({ report: 'cycles', path: 'src' }, rooted).error.message, /path does not apply/);
  assert.match(report({ report: 'summary', metric: 'loc' }, rooted).error.message, /metric and n apply to report=files/);
});

test('the tool description names the path forms and the scope field', () => {
  const frame = call({ jsonrpc: '2.0', id: 9, method: 'tools/list' });
  const { description } = frame.result.tools[0];
  assert.match(description, /`path` narrows summary/);
  assert.match(description, /scope/);
});

test('every report value answers over the stdio frame path', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let collected = '';
  output.on('data', (chunk) => {
    collected += chunk.toString('utf8');
  });
  const done = serve(sampleSlice, { input, output });
  const args = { files: { report: 'files', n: 3 }, file: { report: 'file', path: 'src/a.ts' }, cycles: { report: 'cycles' }, duplicates: { report: 'duplicates' }, summary: { report: 'summary' }, all: { report: 'all' } };
  REPORTS.forEach((value, index) => {
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'codetriage', arguments: args[value] } })}\n`);
  });
  input.end();
  await done;

  const frames = collected.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.equal(frames.length, REPORTS.length, 'one frame per report, nothing else');
  for (const frame of frames) {
    assert.equal(frame.result.isError, false);
    const payload = JSON.parse(frame.result.content[0].text);
    assert.ok(REPORTS.includes(payload.report), `payload names its report: ${payload.report}`);
  }
});

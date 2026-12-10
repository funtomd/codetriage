// Requirement 8.1-8.5: the four methods and the notification, the three tools,
// every argument validated against its schema, an error frame for a malformed line
// / unknown method / unknown tool / out-of-range count, and survival of a bad frame.
// The server is driven over a pair of in-memory streams.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

import { handleLine, serve } from '../src/consumers/mcp.js';
import { sampleSlice } from './fixtures/slice-sample.js';

function call(message) {
  return handleLine(sampleSlice, JSON.stringify(message));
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

test('tools/list returns the five documented tools with a schema each', () => {
  const frame = call({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = frame.result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ['cycles', 'duplicates', 'file_report', 'project_summary', 'worst_files']);
  for (const tool of frame.result.tools) {
    assert.ok(tool.description);
    assert.equal(tool.inputSchema.type, 'object');
  }
});

test('tools/call worst_files ranks with the requested metric and count', () => {
  const frame = call({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'worst_files', arguments: { metric: 'score', n: 2 } } });
  const payload = payloadOf(frame);
  assert.equal(payload.metric, 'score');
  assert.equal(payload.n, 2);
  assert.ok(payload.files.length <= 2);
  assert.ok(payload.weights);
  assert.equal(payload.total, 3);
  assert.ok(typeof payload.files[0].score === 'number');
});

test('tools/call cycles returns the groups', () => {
  const payload = payloadOf(call({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'cycles', arguments: {} } }));
  assert.equal(payload.total, 1);
  assert.deepEqual(payload.groups[0].members, ['src/a.ts', 'src/b.ts']);
});

test('tools/call duplicates returns the pairs with line ranges', () => {
  const payload = payloadOf(call({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'duplicates', arguments: {} } }));
  assert.equal(payload.total, 1);
  assert.deepEqual(payload.pairs[0].a, { path: 'src/a.ts', start: 1, end: 10 });
  assert.deepEqual(payload.pairs[0].b, { path: 'src/b.ts', start: 5, end: 14 });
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
  const frame = call({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  assert.equal(frame.error.code, -32601);
});

test('an out-of-range count is -32602', () => {
  const frame = call({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'worst_files', arguments: { metric: 'score', n: 5000 } } });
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


test('tools/list returns exactly the five tools with a schema each', () => {
  const frame = call({ jsonrpc: '2.0', id: 20, method: 'tools/list' });
  const names = frame.result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ['cycles', 'duplicates', 'file_report', 'project_summary', 'worst_files']);
  const report = frame.result.tools.find((tool) => tool.name === 'file_report');
  assert.deepEqual(report.inputSchema.required, ['path'], 'path is required on file_report');
  for (const tool of frame.result.tools) {
    assert.ok(tool.description);
    assert.equal(tool.inputSchema.type, 'object');
  }
});

test('tools/call file_report answers the record, score, rank, cycle and measured flags', () => {
  const payload = payloadOf(call({ jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'file_report', arguments: { path: 'src/a.ts' } } }));
  assert.equal(payload.path, 'src/a.ts');
  // the record is a canonical metrics/v1 row, including v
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
  assert.deepEqual(payload.rank, { position: 1, of: 3 }, 'the ranking of the same slice in memory');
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

test('tools/call file_report on a file outside a cycle answers cycle: null', () => {
  const payload = payloadOf(call({ jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'file_report', arguments: { path: 'src/c.py' } } }));
  assert.equal(payload.cycle, null);
  assert.equal(payload.record.in_cycle, null);
  assert.equal(payload.measured.in_cycle, false);
});

test('tools/call file_report on an unknown path is a clear error with up to five closest paths', () => {
  const frame = call({ jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'file_report', arguments: { path: 'src/nope.ts' } } });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown file: src\/nope\.ts/);
  assert.ok(Array.isArray(frame.error.data.closest));
  assert.ok(frame.error.data.closest.length <= 5 && frame.error.data.closest.length > 0);
  assert.ok(frame.error.data.closest.includes('src/a.ts'), 'the nearest paths are offered, not silence');
});

test('tools/call file_report without a path is invalid params', () => {
  const frame = call({ jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'file_report', arguments: {} } });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /path/);
});

test('tools/call file_report keeps migrations null instead of zero', () => {
  const withMigration = {
    ...sampleSlice,
    files: [
      ...sampleSlice.files,
      { path: 'migrations/001.ts', language: 'typescript', loc: 20, rloc: 18, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: false, dup_lines: 0 },
    ],
  };
  const frame = handleLine(withMigration, JSON.stringify({ jsonrpc: '2.0', id: 25, method: 'tools/call', params: { name: 'file_report', arguments: { path: 'migrations/001.ts' } } }));
  const payload = JSON.parse(frame.result.content[0].text);
  assert.equal(payload.record.complexity, null);
  assert.equal(payload.measured.complexity, false, 'unmeasured, not a measured zero');
  assert.equal(payload.measured.loc, true);
});

test('tools/call project_summary answers counts, sums, cycles, clones and the analyzer table', () => {
  const payload = payloadOf(call({ jsonrpc: '2.0', id: 26, method: 'tools/call', params: { name: 'project_summary', arguments: {} } }));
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
  assert.equal(payload.unmeasured_files.complexity, 3, 'every record says how many were not measured');
  assert.equal(payload.unmeasured_files.loc, undefined, 'a measured field is not listed');
});

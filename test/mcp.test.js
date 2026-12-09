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

test('tools/list returns exactly the three tools with a schema each', () => {
  const frame = call({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = frame.result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ['cycles', 'duplicates', 'worst_files']);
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

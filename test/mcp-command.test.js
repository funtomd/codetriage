// The mcp command's startup order, which is what makes the server look alive: initialize is
// answered before any analysis runs, tools/list completes the handshake and only then does the
// slice start assembling, the first tools/call waits for it and each later one reads the cached
// answer, a failed analysis answers that call with an error instead of killing the stream, and
// the install offer is not on the handshake's path. Driven over the real frame path with
// in-memory streams.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

import { run } from '../src/commands/mcp.js';
import { handleLine } from '../src/consumers/mcp.js';
import { sampleSlice } from './fixtures/slice-sample.js';

// A macrotask, so every pending microtask (the serve chain) has run before the assertion.
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function harness() {
  const input = new PassThrough();
  const output = new PassThrough();
  const frames = [];
  let text = '';
  output.on('data', (chunk) => {
    text += chunk.toString('utf8');
    let index;
    while ((index = text.indexOf('\n')) >= 0) {
      frames.push(JSON.parse(text.slice(0, index)));
      text = text.slice(index + 1);
    }
  });
  return { input, output, frames };
}

const frame = (id, method, params) => `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`;
const call = (id, args) => frame(id, 'tools/call', { name: 'codetriage', arguments: args });

// The offer never settles: this is the point — a hanging offer cannot hold a frame.
function command(streams, assemble) {
  return run({
    path: '.',
    input: streams.input,
    stdout: streams.output,
    stderr: { write() {} },
    runtime: {},
    platform: 'win32',
    env: {},
    assemble,
    startInstall: () => new Promise(() => {}),
  });
}

test('initialize and tools/list answer before the slice is even started', async () => {
  const streams = harness();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const done = command(streams, () => {
    calls += 1;
    return gate.then(() => sampleSlice);
  });

  streams.input.write(frame(1, 'initialize', { protocolVersion: '2025-06-18' }));
  await tick();
  assert.equal(streams.frames.length, 1);
  assert.equal(streams.frames[0].result.serverInfo.name, 'codetriage');
  assert.equal(calls, 0, 'initialize is answered without touching the analysis');

  streams.input.write(frame(2, 'tools/list'));
  await tick();
  assert.equal(streams.frames.length, 2, 'tools/list is answered before the slice exists');
  assert.equal(streams.frames[1].result.tools.length, 1);
  assert.equal(calls, 1, 'the analysis starts once the handshake is answered, not before');

  release();
  streams.input.end();
  await done;
});

test('the first tools/call waits for the slice and answers the same payload as a warm one', async () => {
  const streams = harness();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const done = command(streams, () => {
    calls += 1;
    return gate.then(() => sampleSlice);
  });

  streams.input.write(frame(1, 'initialize', {}));
  streams.input.write(call(2, { report: 'summary' }));
  await tick();
  assert.equal(streams.frames.length, 1, 'the call is held, and the handshake already answered');

  release();
  await tick();
  assert.equal(streams.frames.length, 2);
  const warm = handleLine(sampleSlice, JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'codetriage', arguments: { report: 'summary' } } }));
  assert.deepEqual(streams.frames[1].result, warm.result, 'the payload is the one the slice always produced');

  streams.input.end();
  await done;
});

test('a second call is answered from the cached slice, not a second analysis', async () => {
  const streams = harness();
  let calls = 0;
  const done = command(streams, () => {
    calls += 1;
    return Promise.resolve(sampleSlice);
  });

  streams.input.write(call(1, { report: 'cycles' }));
  streams.input.write(call(2, { report: 'cycles' }));
  await tick();

  assert.equal(calls, 1, 'one analysis for the whole session');
  assert.equal(streams.frames.length, 2);
  assert.deepEqual(streams.frames[1].result, streams.frames[0].result, 'the cached answer repeats');

  streams.input.end();
  await done;
});

test('a failed analysis answers that call with the failure and keeps serving', async () => {
  const streams = harness();
  const done = command(streams, () => Promise.reject(new Error('analyzer exploded')));

  streams.input.write(call(1, { report: 'files' }));
  await tick();
  assert.equal(streams.frames.length, 1);
  assert.equal(streams.frames[0].error.code, -32603);
  assert.match(streams.frames[0].error.message, /the analysis failed: analyzer exploded/);

  streams.input.write(call(2, { report: 'files' }));
  streams.input.write(frame(3, 'ping'));
  await tick();
  assert.equal(streams.frames.length, 3, 'the stream survived the failure');
  assert.equal(streams.frames[1].error.code, -32603, 'the next call reports the same failure');
  assert.deepEqual(streams.frames[2].result, {}, 'and protocol methods still answer');

  streams.input.end();
  await done;
});

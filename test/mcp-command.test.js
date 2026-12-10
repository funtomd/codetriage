// The mcp command's startup order, which is what makes the server look alive: initialize, the
// initialized notification and tools/list are all answered before any analysis runs, the first
// tools/call starts it and waits, each later call reads the cached answer, a failed analysis
// answers that call with an error instead of killing the stream, and the install offer runs once
// after the handshake is answered — never between its frames. Driven over the real frame path
// with in-memory streams.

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
function command(streams, assemble, overrides = {}) {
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
    ...overrides,
  });
}

test('the install offer is not started before the initialize answer, and starts after the next one', async () => {
  const streams = harness();
  const order = [];
  const write = streams.output.write.bind(streams.output);
  streams.output.write = (chunk) => {
    order.push('frame');
    return write(chunk);
  };
  const done = command(
    streams,
    () => new Promise(() => {}),
    {
      startInstall: async () => {
        order.push('offer');
        return 0;
      },
    },
  );

  streams.input.write(frame(1, 'initialize', {}));
  await tick();
  assert.deepEqual(order, ['frame'], 'initialize is answered before any offer probe runs');

  streams.input.write(frame(2, 'tools/list'));
  await tick();
  assert.deepEqual(order, ['frame', 'frame', 'offer'], 'the offer starts once the handshake is answered, not between its frames');
  assert.equal(streams.frames.length, 2);

  streams.input.write(frame(3, 'tools/list'));
  await tick();
  assert.equal(order.filter((entry) => entry === 'offer').length, 1, 'and it runs once');

  streams.input.end();
  await done;
});

test('initialize, the initialized notification and tools/list all answer before the slice starts', async () => {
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

  streams.input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  streams.input.write(frame(2, 'tools/list'));
  await tick();
  assert.equal(streams.frames.length, 2, 'tools/list answers the round after initialize');
  assert.equal(streams.frames[1].result.tools.length, 1);
  assert.equal(calls, 0, 'nothing runs until a call asks for the slice: the analysis blocks the loop');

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
  assert.equal(calls, 1, 'the call is what starts the analysis');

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

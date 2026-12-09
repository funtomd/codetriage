// `setup` behaviour in the paths a machine can test without a terminal or network:
// non-TTY prints the pip command and installs nothing, a missing interpreter exits 2,
// and an already-present lizard exits 0.

import test from 'node:test';
import assert from 'node:assert/strict';

import { run as setupRun } from '../src/commands/setup.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

function sinks() {
  let out = '';
  let err = '';
  return { stdout: { write(c) { out += c; } }, stderr: { write(c) { err += c; } }, get out() { return out; }, get err() { return err; } };
}

test('non-TTY prints the pip command, runs nothing and exits 0', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: false });
  const sink = sinks();
  const code = await setupRun({ runtime, isTTY: false, env: {}, stdout: sink.stdout, stderr: sink.stderr, path: '.' });
  assert.equal(code, 0);
  assert.match(sink.out, /pip install --user lizard/);
  assert.ok(!runtime.calls.some((call) => call.includes('pip install')), 'installs nothing');
});

test('no Python exits 2 with the Python download hint', async () => {
  const sink = sinks();
  const code = await setupRun({ runtime: makeRuntime({ python: {} }), isTTY: false, env: {}, stdout: sink.stdout, stderr: sink.stderr });
  assert.equal(code, 2);
  assert.match(sink.err, /Python 3 is required/);
});

test('an already-installed lizard exits 0 without prompting', async () => {
  const sink = sinks();
  const code = await setupRun({ runtime: makeRuntime({ python: { py: 0 }, lizard: true }), isTTY: false, env: {}, stdout: sink.stdout, stderr: sink.stderr });
  assert.equal(code, 0);
  assert.match(sink.out, /already installed/);
});

test('CODETRIAGE_NO_PROMPT forces the print-only path even on a TTY', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: false });
  const sink = sinks();
  const code = await setupRun({ runtime, isTTY: true, env: { CODETRIAGE_NO_PROMPT: '1' }, stdout: sink.stdout, stderr: sink.stderr });
  assert.equal(code, 0);
  assert.match(sink.out, /pip install --user lizard/);
  assert.ok(!runtime.calls.some((call) => call.includes('pip install')), 'installs nothing');
});

// `setup` reruns the installer by hand: it installs on a TTY yes and prints (never
// installs) without a TTY.

import test from 'node:test';
import assert from 'node:assert/strict';

import { run as setupRun } from '../src/commands/setup.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

test('setup installs Python then lizard on a TTY yes', async () => {
  const runtime = makeRuntime({ python: {}, installMakesPython: true, pipThenLizard: true });
  const stdout = sink();
  const code = await setupRun({ runtime, platform: 'win32', env: {}, isTTY: true, ask: async () => true, managers: { winget: true }, stdout });
  assert.equal(code, 0);
  assert.ok(runtime.calls.some((call) => call.startsWith('winget ')), 'ran the manager');
  assert.ok(runtime.calls.some((call) => call.includes('pip')), 'ran pip');
});

test('setup without a TTY prints and installs nothing', async () => {
  const runtime = makeRuntime({ python: {} });
  const stdout = sink();
  const code = await setupRun({ runtime, platform: 'win32', env: {}, isTTY: false, stdout });
  assert.equal(code, 0);
  assert.match(stdout.text, /not installing/);
  assert.ok(!runtime.calls.some((call) => call.includes('pip')), 'installs nothing');
});

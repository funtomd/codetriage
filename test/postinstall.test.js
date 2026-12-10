// The postinstall wrapper: skip, CI short-circuit, present path, and "always exit 0".

import test from 'node:test';
import assert from 'node:assert/strict';

import { postinstall } from '../scripts/postinstall.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

test('CODETRIAGE_SKIP_SETUP runs no detection at all', async () => {
  const runtime = makeRuntime({});
  const code = await postinstall({ env: { CODETRIAGE_SKIP_SETUP: '1' }, runtime, stdout: sink() });
  assert.equal(code, 0);
  assert.equal(runtime.calls.length, 0, 'no command was run');
});

test('CI reports and installs nothing, exit 0', async () => {
  const runtime = makeRuntime({ python: {} });
  const stdout = sink();
  const code = await postinstall({ env: { CI: 'true' }, isTTY: true, platform: 'win32', runtime, stdout, ask: async () => { throw new Error('must not prompt in CI'); } });
  assert.equal(code, 0);
  assert.ok(!runtime.calls.some((call) => call.includes('pip')), 'no install');
  assert.match(stdout.text, /not installing/);
});

test('a fully installed machine reports present lines and prompts nothing', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, where: true });
  const stdout = sink();
  const code = await postinstall({ env: {}, isTTY: true, platform: 'win32', runtime, stdout });
  assert.equal(code, 0);
  assert.match(stdout.text, /dependency-cruiser: present/);
  assert.match(stdout.text, /lizard: present/);
  // The agent step runs here too: the skill lands beside the server entry on the postinstall path.
  assert.match(stdout.text, /skill codetriage installed/);
});

test('it always resolves 0, even with nothing installed and no TTY', async () => {
  const runtime = makeRuntime({ python: {} });
  const code = await postinstall({ env: {}, isTTY: false, platform: 'win32', runtime, stdout: sink() });
  assert.equal(code, 0);
});

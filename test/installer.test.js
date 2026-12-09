// The interactive installer: the platform-command selector, and the prompt paths
// (yes / no), the CI + non-TTY short-circuit, CODETRIAGE_YES, and the no-sudo Linux
// path. Every external command goes through the fake runtime; no network, no package
// manager is ever really run.

import test from 'node:test';
import assert from 'node:assert/strict';

import { selectPythonInstall, runInstaller, DISABLED_FIELDS } from '../src/installer.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

test('the selector picks the platform Python install command, elevation-safe', () => {
  assert.match(selectPythonInstall('win32', { winget: true }).command, /^winget install --id Python\.Python\.3\.12/);
  assert.equal(selectPythonInstall('win32', {}).run, null, 'no winget -> manual URL');
  assert.match(selectPythonInstall('win32', {}).command, /python\.org/);
  assert.equal(selectPythonInstall('darwin', { brew: true }).run[0], 'brew');
  const apt = selectPythonInstall('linux', { apt: true });
  assert.equal(apt.run, null, 'apt needs elevation -> print only, never run');
  assert.match(apt.command, /apt-get install -y python3/);
  assert.equal(selectPythonInstall('linux', {}).run, null);
});

test('a yes installs Python then lizard and reports it', async () => {
  const runtime = makeRuntime({ python: {}, installMakesPython: true, pipThenLizard: true });
  let asked = 0;
  const stdout = sink();
  const code = await runInstaller({ runtime, platform: 'win32', env: {}, isTTY: true, stdout, ask: async () => { asked += 1; return true; }, managers: { winget: true } });
  assert.equal(code, 0);
  assert.equal(asked, 1, 'asked once');
  assert.ok(runtime.calls.some((call) => call.startsWith('winget ')), 'ran winget');
  assert.ok(runtime.calls.some((call) => call.includes('pip')), 'ran pip for lizard');
  assert.match(stdout.text, /about to run: winget/);
  assert.ok(DISABLED_FIELDS.every((field) => stdout.text.includes(field)), 'names the disabled fields');
  assert.match(stdout.text, /complexity metrics are enabled/);
});

test('a no installs nothing and leaves the fields null', async () => {
  const runtime = makeRuntime({ python: {} });
  let asked = 0;
  const stdout = sink();
  const code = await runInstaller({ runtime, platform: 'win32', env: {}, isTTY: true, stdout, ask: async () => { asked += 1; return false; }, managers: { winget: true } });
  assert.equal(code, 0);
  assert.equal(asked, 1);
  assert.ok(!runtime.calls.some((call) => call.startsWith('winget ')), 'no install');
  assert.ok(!runtime.calls.some((call) => call.includes('pip')), 'no pip');
  assert.match(stdout.text, /declined/);
});

test('CI sets no prompt and no install', async () => {
  const runtime = makeRuntime({ python: {} });
  let asked = 0;
  const stdout = sink();
  const code = await runInstaller({ runtime, platform: 'win32', env: { CI: 'true' }, isTTY: true, stdout, ask: async () => { asked += 1; return true; }, managers: { winget: true } });
  assert.equal(code, 0);
  assert.equal(asked, 0, 'never prompted in CI');
  assert.ok(!runtime.calls.some((call) => call.startsWith('winget ')));
  assert.match(stdout.text, /not installing \(CI/);
});

test('no TTY never prompts', async () => {
  const runtime = makeRuntime({ python: {} });
  let asked = 0;
  const stdout = sink();
  await runInstaller({ runtime, platform: 'win32', env: {}, isTTY: false, stdout, ask: async () => { asked += 1; return true; }, managers: { winget: true } });
  assert.equal(asked, 0);
  assert.ok(!runtime.calls.some((call) => call.includes('pip')));
});

test('CODETRIAGE_YES installs without asking', async () => {
  const runtime = makeRuntime({ python: {}, installMakesPython: true, pipThenLizard: true });
  let asked = 0;
  const stdout = sink();
  await runInstaller({ runtime, platform: 'win32', env: { CODETRIAGE_YES: '1' }, isTTY: true, stdout, ask: async () => { asked += 1; return false; }, managers: { winget: true } });
  assert.equal(asked, 0, 'never asked');
  assert.ok(runtime.calls.some((call) => call.startsWith('winget ')));
  assert.ok(runtime.calls.some((call) => call.includes('pip')));
});

test('Python present, lizard missing: installs only lizard', async () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: false, pipThenLizard: true });
  const stdout = sink();
  await runInstaller({ runtime, platform: 'win32', env: {}, isTTY: true, stdout, ask: async () => true, managers: { winget: true } });
  assert.ok(runtime.calls.some((call) => call.includes('pip')), 'installed lizard');
  assert.ok(!runtime.calls.some((call) => call.startsWith('winget ')), 'did not touch Python');
});

test('Linux apt is printed, never run with sudo', async () => {
  const runtime = makeRuntime({ python: {} });
  const stdout = sink();
  await runInstaller({ runtime, platform: 'linux', env: {}, isTTY: true, stdout, ask: async () => true, managers: { apt: true } });
  assert.ok(!runtime.calls.some((call) => /apt/.test(call)), 'never ran apt');
  assert.match(stdout.text, /run it yourself/);
  assert.match(stdout.text, /never runs sudo/);
});

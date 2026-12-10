// The interactive installer: the platform-command selector, and the prompt paths
// (yes / no), the CI + non-TTY short-circuit, CODETRIAGE_YES, and the no-sudo Linux
// path. Every external command goes through the fake runtime; no network, no package
// manager is ever really run. The offer on a first run (slice, mcp) is covered at the
// end: asked once, remembered, and silent when nothing is missing.

import test from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

import { selectPythonInstall, runInstaller, offerSetup, DISABLED_FIELDS } from '../src/installer.js';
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

test('the offer asks the terminal when no consent reader is injected', () => {
  // The first interactive run on a machine without lizard is exactly this path: no
  // injected ask, a TTY, and the answer comes from stdin. It used to throw
  // "ask is not a function" before any slicing happened.
  const installerUrl = new URL('../src/installer.js', import.meta.url).href;
  const script = `
    import { runInstaller } from ${JSON.stringify(installerUrl)};
    const runtime = {
      sep: '\\\\',
      join: (...parts) => parts.join('/'),
      dirname: (target) => target.replace(/[\\\\/][^\\\\/]+$/, ''),
      resolve: (target) => target,
      exists: (target) => /depcruise|jscpd/.test(target),
      stat: () => ({ size: 1 }),
      cacheDir: () => '/cache',
      mkdirp: () => {},
      writeText: () => {},
      execFile: (file, args = []) => {
        if (file === 'where' || file === 'which') return { status: 0, stdout: 'C:/bin/' + args[0], stderr: '' };
        if (args.includes('lizard') && args.includes('--version')) return { status: 1, stdout: '', stderr: 'missing' };
        if (args[args.length - 1] === '--version') return String(file).includes('py') ? { status: 0, stdout: 'Python 3', stderr: '' } : { status: 1, stdout: '', stderr: '' };
        return { status: 0, stdout: '', stderr: '' };
      },
    };
    await runInstaller({ runtime, platform: 'win32', env: {}, isTTY: true, stdout: process.stdout, managers: { winget: true } });
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { input: 'n\n', encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /missing: lizard/);
  assert.match(result.stdout, /Install now\? \[Y\/n\]/, 'the question reached the terminal');
  assert.match(result.stdout, /declined/, 'and the answer was honoured');
  assert.ok(!/TypeError|is not a function/.test(result.stderr), 'no crash on the default consent reader');
});

test('Linux apt is printed, never run with sudo', async () => {
  const runtime = makeRuntime({ python: {} });
  const stdout = sink();
  await runInstaller({ runtime, platform: 'linux', env: {}, isTTY: true, stdout, ask: async () => true, managers: { apt: true } });
  assert.ok(!runtime.calls.some((call) => /apt/.test(call)), 'never ran apt');
  assert.match(stdout.text, /run it yourself/);
  assert.match(stdout.text, /never runs sudo/);
});

test('a vendor CLI that throws is reported as one line and the run still returns 0', async () => {
  // The registration step is the one whose failure is never the run's failure: an unexpected
  // exception from a vendor CLI call, a spawn failure or a filesystem error must not turn
  // `setup` or `postinstall` into a non-zero exit.
  const runtime = makeRuntime({
    python: { py: 0 },
    lizard: true,
    where: true,
    agents: { opencode: 'absent', claude: 'absent', codex: 'absent' },
    execThrows: (file) => /(opencode|claude|codex)$/.test(String(file).replace(/\.(exe|cmd|bat|ps1)$/i, '')),
  });
  const stdout = sink();
  const code = await runInstaller({ runtime, platform: 'win32', env: {}, isTTY: false, stdout, agents: true });
  assert.equal(code, 0, 'a throwing registration is still a successful run');
  assert.match(stdout.text, /agent integration failed: spawn .*opencode ENOENT/);
  assert.equal(stdout.text.split('\n').filter((line) => line.includes('agent integration failed')).length, 1, 'one line, not a stack');
});

// --- the offer on a first run (B5) -------------------------------------------------

// Python present, lizard missing, both analyzers hoisted, all through the fake runtime.
function offerRuntime({ python = { py: 0 }, lizard = false, withAnalyzers = true } = {}) {
  const written = new Set();
  const runtime = makeRuntime({
    python,
    lizard,
    exists: (target) => (withAnalyzers && /\.bin[\\/](depcruise|jscpd)\.cmd$/.test(target)) || written.has(target),
    writeText: (target) => written.add(target),
  });
  return { runtime, written };
}

test('the first TTY run with lizard missing prints the block and asks once', async () => {
  const { runtime, written } = offerRuntime();
  let asked = 0;
  const stdout = sink();
  const code = await offerSetup({ runtime, platform: 'win32', env: {}, isTTY: true, stdout, ask: async () => { asked += 1; return false; }, managers: { winget: true } });
  assert.equal(code, 0);
  assert.equal(asked, 1, 'asked once');
  assert.match(stdout.text, /missing: lizard/);
  assert.ok(DISABLED_FIELDS.every((field) => stdout.text.includes(field)), 'names the disabled fields');
  assert.match(stdout.text, /about to run: .*pip install/);
  assert.match(stdout.text, /declined/);
  assert.ok([...written].some((target) => /setup-declined$/.test(target)), 'the decline is remembered');
  assert.ok(!runtime.calls.some((call) => call.includes('pip')), 'nothing was installed');
});

test('the second run does not ask again after a decline', async () => {
  const { runtime } = offerRuntime();
  await offerSetup({ runtime, platform: 'win32', env: {}, isTTY: true, stdout: sink(), ask: async () => false, managers: { winget: true } });
  let asked = 0;
  const second = sink();
  const code = await offerSetup({ runtime, platform: 'win32', env: {}, isTTY: true, stdout: second, ask: async () => { asked += 1; return true; }, managers: { winget: true } });
  assert.equal(code, 0);
  assert.equal(asked, 0, 'never asked twice');
  assert.equal(second.text, '', 'and nothing is printed');
});

test('the offer never prompts or installs in CI or without a TTY', async () => {
  for (const isTTY of [true, false]) {
    const { runtime } = offerRuntime();
    let asked = 0;
    const stdout = sink();
    const env = isTTY ? { CI: 'true' } : {};
    await offerSetup({ runtime, platform: 'win32', env, isTTY, stdout, ask: async () => { asked += 1; return true; }, managers: { winget: true } });
    assert.equal(asked, 0, 'never prompted');
    assert.ok(!runtime.calls.some((call) => call.includes('pip')), 'never installed');
    assert.match(stdout.text, /not installing \(CI \/ non-interactive\)/);
  }
});

test('the offer is silent on a machine where everything resolved', async () => {
  const { runtime } = offerRuntime({ lizard: true });
  let asked = 0;
  const stdout = sink();
  const code = await offerSetup({ runtime, platform: 'win32', env: {}, isTTY: true, stdout, ask: async () => { asked += 1; return true; }, managers: { winget: true } });
  assert.equal(code, 0);
  assert.equal(asked, 0);
  assert.equal(stdout.text, '', 'a healthy run says nothing');
});

test('the offer respects the skip and yes switches', async () => {
  const skippedRuntime = offerRuntime();
  const skipped = sink();
  await offerSetup({ runtime: skippedRuntime.runtime, platform: 'win32', env: { CODETRIAGE_SKIP_SETUP: '1' }, isTTY: true, stdout: skipped, ask: async () => true, managers: { winget: true } });
  assert.equal(skipped.text, '');

  const yes = offerRuntime();
  const stdout = sink();
  await offerSetup({ runtime: yes.runtime, platform: 'win32', env: { CODETRIAGE_YES: '1' }, isTTY: true, stdout, ask: async () => false, managers: { winget: true } });
  assert.ok(yes.runtime.calls.some((call) => call.includes('pip')), 'CODETRIAGE_YES installs');
});

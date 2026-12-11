// The setup step asks which detected agents should get the MCP server: only a TTY asks, the
// picker's answer is the only thing registered, and without a person the run keeps the bytes it
// printed before the question existed.

import test from 'node:test';
import assert from 'node:assert/strict';

import { installIntegrations } from '../src/integrations.js';
import { run as setupRun } from '../src/commands/setup.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

const HOME = 'C:/home';

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

function runtimeFor({ path = {}, dirs = [], files = [], agents = {}, ...rest } = {}) {
  const known = new Set([...dirs, ...files].map((entry) => entry.replace(/\\/g, '/')));
  return makeRuntime({
    where: path,
    exists: (target) => known.has(String(target).replace(/\\/g, '/')),
    agents,
    ...rest,
  });
}

// A stand-in for a real terminal: the picker itself is injected everywhere here.
const TTY = { isTTY: true };

const ALL_ABSENT = { path: { opencode: true, claude: true, codex: true }, agents: { opencode: 'absent', claude: 'absent', codex: 'absent' } };

function asked(select) {
  const calls = [];
  return {
    calls,
    select: async (input) => {
      calls.push(input);
      return select(input);
    },
  };
}

test('a run with no TTY keeps the bytes it printed before the question existed', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const stdout = sink();
  const stderr = sink();
  const result = await installIntegrations({
    runtime,
    env: {},
    stdout,
    stderr,
    home: HOME,
    select: async () => { throw new Error('must not ask without a TTY'); },
  });

  // Captured from `main` at 33ef95b: the detection table and the registration rows come out in
  // exactly that order, and the skill/command rows follow them; a run with no TTY renders no
  // escape sequence, so the question leaves no mark in the stream.
  const before = 'codetriage: opencode: found via PATH\n'
    + 'codetriage: Claude Code: found via PATH\n'
    + 'codetriage: Codex: found via PATH\n'
    + 'codetriage: opencode (found via PATH) — MCP tool registered: npx -y @funtomd/codetriage mcp\n'
    + 'codetriage: Claude Code (found via PATH) — MCP tool registered: npx -y @funtomd/codetriage mcp\n'
    + 'codetriage: Codex (found via PATH) — MCP tool registered: npx -y @funtomd/codetriage mcp\n';
  assert.ok(stdout.text.startsWith(before), `the MCP part is byte-identical: ${stdout.text}`);
  assert.equal(stdout.text.indexOf('\x1b'), -1, 'no ANSI escape in a run with no TTY');

  const assets = stdout.text
    .slice(before.length)
    .split('\n')
    .filter(Boolean)
    .map((line) => line.replace(/^codetriage: /, '').split(' installed: ')[0]);
  assert.deepEqual(assets, [
    'opencode — skill codetriage',
    'opencode — command /codetriage',
    'opencode — command /codetriage-refresh',
    'Claude Code — skill codetriage',
    'Codex — skill codetriage',
  ]);

  assert.match(stderr.text, /no question \(stdin is not a TTY\) — every agent found is selected/);
  assert.equal(result.results.length, 3);
  assert.equal(result.assets.length, 5);
});

test('CODETRIAGE_YES answers the agent question with every agent found', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const stdout = sink();
  const stderr = sink();
  const result = await installIntegrations({
    runtime,
    env: { CODETRIAGE_YES: '1' },
    stdout,
    stderr,
    home: HOME,
    isTTY: true,
    select: async () => { throw new Error('CODETRIAGE_YES must not ask'); },
  });
  assert.equal(result.results.length, 3);
  assert.match(stderr.text, /no question \(CODETRIAGE_YES=1\)/);
});

test('a TTY run asks, and only the checked agents are written to', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const stdout = sink();
  const stderr = sink();
  const picker = asked(() => ({ ids: ['claude'], aborted: false }));

  const result = await installIntegrations({ runtime, env: {}, stdout, stderr, home: HOME, isTTY: true, stdin: TTY, select: picker.select });

  assert.equal(picker.calls.length, 1, 'the question is asked once');
  assert.deepEqual(picker.calls[0].items, [
    { id: 'opencode', label: 'opencode', via: 'PATH' },
    { id: 'claude', label: 'Claude Code', via: 'PATH' },
    { id: 'codex', label: 'Codex', via: 'PATH' },
  ]);
  assert.deepEqual(result.results.map((entry) => entry.agent.id), ['claude']);
  assert.ok(runtime.calls.some((call) => call.includes('claude mcp add')), 'the checked agent is registered');
  assert.ok(!runtime.calls.some((call) => call.includes('opencode mcp add')), 'an unchecked agent is never written');
  assert.ok(!runtime.calls.some((call) => call.includes('codex mcp add')));
  assert.equal(stderr.text, '', 'a run that asked says nothing about a default');
});

test('ctrl+c leaves nothing selected and registers nothing', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const stdout = sink();
  const result = await installIntegrations({
    runtime,
    env: {},
    stdout,
    stderr: sink(),
    home: HOME,
    isTTY: true,
    stdin: TTY,
    select: async () => ({ ids: [], aborted: true }),
  });
  assert.equal(result.aborted, true);
  assert.deepEqual(result.results, []);
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0, 'nothing is written');
  assert.match(stdout.text, /cancelled — no agent configuration was written/);
});

test('enter with every box unchecked registers nothing and still succeeds', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const stdout = sink();
  const result = await installIntegrations({
    runtime,
    env: {},
    stdout,
    stderr: sink(),
    home: HOME,
    isTTY: true,
    stdin: TTY,
    select: async () => ({ ids: [], aborted: false }),
  });
  assert.equal(result.skipped, false);
  assert.deepEqual(result.results, []);
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0);
  assert.match(stdout.text, /nothing selected — no agent configuration was written/);
});

test('--agents bypasses the question and names the ids it was given', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const stdout = sink();
  const stderr = sink();
  const result = await installIntegrations({
    runtime,
    env: {},
    stdout,
    stderr,
    home: HOME,
    isTTY: true,
    stdin: TTY,
    agents: ['opencode', 'codex'],
    select: async () => { throw new Error('--agents must not ask'); },
  });
  assert.deepEqual(result.results.map((entry) => entry.agent.id), ['opencode', 'codex']);
  assert.ok(!runtime.calls.some((call) => call.includes('claude mcp add')));
  assert.equal(stderr.text, '', 'a flag is not a default');
});

test('a selected agent that is not installed gets nothing written', async () => {
  const runtime = runtimeFor({ path: { opencode: true }, agents: { opencode: 'absent' } });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME, agents: ['claude'] });
  assert.deepEqual(result.results, []);
  assert.ok(!runtime.calls.some((call) => call.includes('claude mcp add')), 'a missing agent is never written');
  assert.match(stdout.text, /no selected agent is installed on this machine — nothing was written/);
});

test('with nothing detected a TTY registers the opencode default and never opens the picker', async () => {
  // Nothing to check means no question: an empty list would answer "nothing selected", which
  // registerAgents would honour as a deliberate choice and the documented default would be lost.
  const runtime = runtimeFor({ agents: { opencode: 'absent' } });
  const stdout = sink();
  const stderr = sink();
  let asked = 0;
  const result = await installIntegrations({
    runtime,
    env: {},
    stdout,
    stderr,
    home: HOME,
    isTTY: true,
    stdin: TTY,
    select: async () => { asked += 1; return { ids: [], aborted: false }; },
  });

  assert.equal(asked, 0, 'the picker is never opened without a line to check');
  assert.ok(stdout.text.includes('no coding agent found on this machine'));
  assert.ok(stdout.text.includes('installing the opencode integration by default'));
  assert.deepEqual(result.results.map((entry) => entry.agent.id), ['opencode'], 'opencode is registered, not nothing');
  assert.ok(runtime.calls.some((call) => call.includes('opencode mcp add')), 'the default is written');
  assert.equal(stdout.text.indexOf('\x1b'), -1, 'no frame is drawn');
  assert.ok(!stdout.text.includes('nothing selected'), 'the run does not contradict its own default');
  assert.equal(stderr.text, '', 'the stdout line already names the default');
});

test('setup passes the flag through, and an aborted picker is still exit 0', async () => {
  const installed = makeRuntime({ python: { py: 0 }, lizard: true, where: true, agents: { opencode: 'absent', claude: 'absent', codex: 'absent' } });
  const stdout = sink();
  const code = await setupRun({
    runtime: installed,
    platform: 'win32',
    env: {},
    isTTY: true,
    stdin: TTY,
    stdout,
    stderr: sink(),
    select: async () => ({ ids: [], aborted: true }),
  });
  assert.equal(code, 0);
  assert.equal(installed.calls.filter((call) => call.includes('mcp add')).length, 0);
  assert.match(stdout.text, /cancelled/);
});

test('repeat runs stay idempotent for the selection that was made', async () => {
  const runtime = runtimeFor(ALL_ABSENT);
  const first = await installIntegrations({ runtime, env: {}, stdout: sink(), stderr: sink(), home: HOME, agents: ['claude'] });
  assert.deepEqual(first.results.map((entry) => entry.action), ['registered']);

  const second = await installIntegrations({ runtime, env: {}, stdout: sink(), stderr: sink(), home: HOME, agents: ['claude'] });
  assert.deepEqual(second.results.map((entry) => entry.action), ['already'], 'a second run reports and writes nothing');
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 1, 'exactly one write across both runs');
});

// Requirement 13: at install time, find the coding agents on the machine, print how each was
// found, and register this package's MCP server in each agent's own global configuration —
// idempotently, without ever overwriting an entry a person wrote. Every command goes through the
// fake runtime, so no real configuration is touched.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AGENTS,
  SERVER_COMMAND,
  agentRows,
  agentState,
  assetTargets,
  detectAgents,
  installIntegrations,
  integrationsSkipped,
  registerAgents,
  searchedPaths,
} from '../src/integrations.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

const HOME = 'C:/home';

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

// The three config directories as the walk sees them, with optional per-agent presence.
function runtimeFor({ path = {}, dirs = [], files = [], agents = {}, ...rest } = {}) {
  const known = new Set([...dirs, ...files].map((entry) => entry.replace(/\\/g, '/')));
  return makeRuntime({
    where: path,
    exists: (target) => known.has(String(target).replace(/\\/g, '/')),
    agents,
    ...rest,
  });
}

const OPENCODE_CONFIG_FILE = `${HOME}/.config/opencode/opencode.jsonc`;

test('each agent is found by PATH, by its config directory, or by both', () => {
  const runtime = runtimeFor({
    path: { opencode: true, codex: true },
    dirs: [`${HOME}/.config/opencode`, `${HOME}/.codex`, `${HOME}/.claude`],
  });
  const found = detectAgents(runtime, { home: HOME });
  const byId = Object.fromEntries(found.map((entry) => [entry.agent.id, entry]));
  assert.equal(byId.opencode.via, 'PATH and config directory');
  assert.equal(byId.codex.via, 'PATH and config directory');
  assert.equal(byId.claude.via, 'config directory');
  assert.equal(byId.claude.found, true);
});

test('with nothing installed it names every path and command it searched', () => {
  const runtime = runtimeFor({});
  const searched = searchedPaths(runtime, { home: HOME });
  assert.equal(searched.length, AGENTS.length);
  for (const entry of searched) {
    assert.ok(entry.command, `names the command for ${entry.label}`);
    assert.match(entry.configDir.replace(/\\/g, '/'), /\.config\/opencode|\.claude|\.codex/);
  }
});

test('one run registers every agent found, with the exact server command', async () => {
  const runtime = runtimeFor({
    path: { opencode: true, claude: true, codex: true },
    agents: { opencode: 'absent', claude: 'absent', codex: 'absent' },
  });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });

  assert.equal(result.skipped, false);
  assert.deepEqual(result.results.map((entry) => entry.action), ['registered', 'registered', 'registered']);
  for (const agent of AGENTS) {
    assert.ok(runtime.calls.some((call) => call.includes(`${agent.cli} mcp add codetriage`)), `${agent.id} was asked to add the server`);
  }
  assert.match(runtime.calls.find((call) => call.includes('opencode mcp add')), /npx -y @funtomd\/codetriage mcp$/);
  for (const line of ['found via PATH', 'MCP tool registered: npx -y @funtomd/codetriage mcp']) {
    assert.ok(stdout.text.includes(line), `the table says ${line}: ${stdout.text}`);
  }
});

test('the second run reports already registered and calls nothing', async () => {
  const runtime = runtimeFor({
    path: { opencode: true, claude: true, codex: true },
    agents: { opencode: 'ours', claude: 'ours', codex: 'ours' },
  });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  assert.deepEqual(result.results.map((entry) => entry.action), ['already', 'already', 'already']);
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0, 'no write on an idempotent run');
  assert.match(stdout.text, /already registered/);
});

test('an entry a person wrote is reported and left alone', async () => {
  const runtime = runtimeFor({
    path: { opencode: true, claude: true, codex: true },
    agents: { opencode: 'absent', claude: 'different', codex: 'absent' },
  });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  const claude = result.results.find((entry) => entry.agent.id === 'claude');
  assert.equal(claude.action, 'skipped');
  assert.match(claude.detail, /expected `npx -y @funtomd\/codetriage mcp`, found `node \/home\/me\/mine\.js`/);
  assert.ok(!runtime.calls.some((call) => call.startsWith('claude mcp add')), 'the hand-written entry is never overwritten');
  assert.match(stdout.text, /left alone/);
});

test('a global config that cannot be read is unknown, so nothing is written and the run still returns', async () => {
  const runtime = runtimeFor({
    path: { opencode: true },
    files: [OPENCODE_CONFIG_FILE],
    readText: () => {
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    },
  });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  const opencode = result.results.find((entry) => entry.agent.id === 'opencode');
  assert.equal(opencode.action, 'skipped');
  assert.match(opencode.detail, /could not be read/);
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0, 'a failed read never causes a write');
  assert.match(stdout.text, /left alone/);
});

test('an entry commented out in the JSONC reads absent, while a live one reads present', () => {
  const commented = runtimeFor({
    path: { opencode: true },
    files: [OPENCODE_CONFIG_FILE],
    readText: () => '{\n  // "codetriage": { "type": "local", "command": ["npx", "-y", "@funtomd/codetriage", "mcp"] },\n  "mcp": { "servers": {} }\n}\n',
  });
  assert.equal(agentState(commented, AGENTS[0], { home: HOME }).state, 'absent');

  const live = runtimeFor({
    path: { opencode: true },
    files: [OPENCODE_CONFIG_FILE],
    readText: () => '{\n  "mcp": { "servers": { "codetriage": { "type": "local", "command": ["npx"] } } }\n}\n',
  });
  assert.equal(agentState(live, AGENTS[0], { home: HOME }).state, 'present');
});

test('an entry nested with env and a command array reads present, so nothing is written', async () => {
  // A real entry holds nested objects the old one-level regex could not cross, so it read absent
  // and setup ran `mcp add` on an entry that already existed.
  const runtime = runtimeFor({
    path: { opencode: true },
    files: [OPENCODE_CONFIG_FILE],
    readText: () => '{\n  "mcp": { "servers": { "codetriage": { "type": "local", "env": { "X": 1 }, "command": ["npx", "-y", "@funtomd/codetriage", "mcp"] } } }\n}\n',
  });
  assert.equal(agentState(runtime, AGENTS[0], { home: HOME }).state, 'present');

  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  const opencode = result.results.find((row) => row.agent.id === 'opencode');
  assert.equal(opencode.action, 'already');
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0, 'an existing entry is never re-added');
});

test('a configuration that cannot be parsed is unknown with the parse error, and nothing is written', async () => {
  const runtime = runtimeFor({
    path: { opencode: true },
    files: [OPENCODE_CONFIG_FILE],
    readText: () => '{\n  "mcp": { "servers": { "codetriage": {\n',
  });
  const state = agentState(runtime, AGENTS[0], { home: HOME });
  assert.equal(state.state, 'unknown', 'an unparseable file is not an empty file');
  assert.match(state.detail, /could not be parsed: ./);

  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  const opencode = result.results.find((row) => row.agent.id === 'opencode');
  assert.equal(opencode.action, 'skipped');
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0, 'a failed parse never causes a write');
  assert.match(stdout.text, /left alone/);
});

test('a genuinely absent entry reads absent and is registered', async () => {
  const emptyConfig = '{\n  "mcp": { "servers": {} }\n}\n';
  const liveConfig = '{\n  "mcp": { "servers": { "codetriage": { "type": "local", "env": { "X": 1 }, "command": ["npx", "-y", "@funtomd/codetriage", "mcp"] } } }\n}\n';
  let runtime;
  // The CLI writes the entry: the file is empty before the add and carries it afterwards.
  runtime = runtimeFor({
    path: { opencode: true },
    files: [OPENCODE_CONFIG_FILE],
    readText: () => (runtime.calls.some((call) => call.includes('mcp add')) ? liveConfig : emptyConfig),
  });
  assert.equal(agentState(runtime, AGENTS[0], { home: HOME }).state, 'absent');

  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  const opencode = result.results.find((row) => row.agent.id === 'opencode');
  assert.equal(opencode.action, 'registered');
  assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 1, 'the absent entry is added once');
});

test('a list command that fails while printing text is unknown, not absent', async () => {
  const runtime = runtimeFor({
    path: { claude: true },
    agents: { claude: 'absent' },
    listRuns: { claude: { status: 1, stdout: 'Error: could not read the configuration file\n', stderr: '' } },
  });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  const claude = result.results.find((entry) => entry.agent.id === 'claude');
  assert.equal(claude.action, 'skipped');
  assert.match(claude.detail, /exited with 1/);
  assert.ok(!runtime.calls.some((call) => call.includes('claude mcp add')), 'a failed list never causes a write');
});

test('with no agent found it prints the search and installs opencode by default', async () => {
  const runtime = runtimeFor({ agents: { opencode: 'absent' } });
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME });
  assert.ok(stdout.text.includes('no coding agent found on this machine'));
  assert.ok(stdout.text.includes('opencode') && stdout.text.includes('.claude') && stdout.text.includes('.codex'));
  assert.deepEqual(result.results.map((entry) => entry.agent.id), ['opencode'], 'opencode is the default, not a failure');
});

test('the skip switch, CI and the setup skip keep every configuration untouched', async () => {
  for (const env of [{ CODETRIAGE_SKIP_AGENTS: '1' }, { CI: 'true' }, { CODETRIAGE_SKIP_SETUP: '1' }]) {
    const runtime = runtimeFor({ path: { opencode: true, claude: true, codex: true }, agents: { opencode: 'absent', claude: 'absent', codex: 'absent' } });
    const stdout = sink();
    const result = await installIntegrations({ runtime, env, stdout, stderr: sink(), home: HOME });
    assert.equal(result.skipped, true, JSON.stringify(env));
    assert.equal(runtime.calls.filter((call) => call.includes('mcp add')).length, 0, JSON.stringify(env));
    assert.match(stdout.text, /skipped/);
    assert.equal(integrationsSkipped(env), true);
  }
  assert.equal(integrationsSkipped({}), false);
});

test('doctor answers, per agent, how it was found and whether the tool is registered', () => {
  const runtime = runtimeFor({
    path: { opencode: true },
    dirs: [`${HOME}/.config/opencode`, `${HOME}/.claude`],
    agents: { opencode: 'ours', claude: 'absent' },
  });
  const rows = agentRows(runtime, { home: HOME });
  assert.equal(rows.length, 3);
  const opencode = rows.find((row) => row.tool === 'opencode');
  assert.equal(opencode.present, true);
  assert.match(opencode.provides, /found via PATH and config directory/);
  const claude = rows.find((row) => row.tool === 'Claude Code');
  assert.equal(claude.present, false);
  assert.match(claude.provides, /found via config directory/);
  assert.match(claude.remediation, /codetriage setup/);
  const codex = rows.find((row) => row.tool === 'Codex');
  assert.match(codex.provides, /not found/);
});

test('the server command keeps the project as the working directory', () => {
  // No path argument and no cwd: the agent starts `npx … mcp` in the project it is working in, so
  // slice artifacts land there and `report: "file"` paths resolve against that repository.
  assert.deepEqual([...SERVER_COMMAND], ['npx', '-y', '@funtomd/codetriage', 'mcp']);
  assert.ok(!SERVER_COMMAND.includes('.'));
});

// XDG_CONFIG_HOME is how a POSIX machine relocates a tool's global configuration, and it arrives
// through the env port so this test never reads the machine it runs on.
test('XDG_CONFIG_HOME relocates opencode and codex, and never Claude', () => {
  const slash = (value) => String(value).replace(/\\/g, '/');
  const env = { XDG_CONFIG_HOME: '/xdg' };
  const runtime = runtimeFor({});
  const searched = searchedPaths(runtime, { home: HOME, env });
  const byLabel = Object.fromEntries(searched.map((entry) => [entry.label, entry]));
  assert.equal(slash(byLabel.opencode.configDir), '/xdg/opencode');
  assert.equal(slash(byLabel.opencode.configFile), '/xdg/opencode/opencode.jsonc');
  assert.equal(slash(byLabel.Codex.configDir), '/xdg/codex');
  assert.equal(slash(byLabel.Codex.configFile), '/xdg/codex/config.toml');
  assert.equal(slash(byLabel['Claude Code'].configDir), 'C:/home/.claude', 'Claude keeps its own directory');
  assert.equal(slash(byLabel['Claude Code'].configFile), 'C:/home/.claude.json');

  const detected = Object.fromEntries(detectAgents(runtime, { home: HOME, env }).map((entry) => [entry.agent.id, entry]));
  assert.equal(slash(detected.opencode.configDir), '/xdg/opencode');

  const skill = assetTargets(runtime, AGENTS.find((agent) => agent.id === 'opencode'), HOME, env)[0];
  assert.equal(slash(skill.path), '/xdg/opencode/skills/codetriage/SKILL.md');

  // Without the variable every agent keeps the path its CLI uses on its own.
  const fallback = searchedPaths(runtime, { home: HOME });
  const plain = Object.fromEntries(fallback.map((entry) => [entry.label, entry]));
  assert.equal(slash(plain.opencode.configFile), 'C:/home/.config/opencode/opencode.jsonc');
  assert.equal(slash(plain.Codex.configFile), 'C:/home/.codex/config.toml');

  // The XDG spec ignores a relative value, so a stray `XDG_CONFIG_HOME=relative` cannot move a
  // configuration into the working directory.
  const relative = Object.fromEntries(searchedPaths(runtime, { home: HOME, env: { XDG_CONFIG_HOME: 'config' } }).map((entry) => [entry.label, entry]));
  assert.equal(slash(relative.opencode.configFile), 'C:/home/.config/opencode/opencode.jsonc');
});

test('the entry opencode is read from is the one XDG names, not the home default', () => {
  const xdgFile = '/xdg/opencode/opencode.jsonc';
  const runtime = runtimeFor({ files: [xdgFile], readText: () => '{}' });
  const opencode = AGENTS.find((agent) => agent.id === 'opencode');
  const withXdg = agentState(runtime, opencode, { home: HOME, cwd: HOME, env: { XDG_CONFIG_HOME: '/xdg' } });
  assert.equal(withXdg.state, 'absent');
  assert.equal(withXdg.detail, 'not configured', 'the XDG file was read');
  const without = agentState(runtime, opencode, { home: HOME, cwd: HOME, env: {} });
  assert.equal(without.detail, 'no global configuration file', 'and the home default was not invented');
});

// The agents differ per platform only in where their binaries live: the commands themselves carry
// no separator and no Windows shim extension, so the same table is right on macOS and Linux.
test('no agent command carries a platform separator or a Windows extension', () => {
  for (const agent of AGENTS) {
    for (const part of [agent.cli, ...agent.add, ...(agent.list ?? []), ...(agent.get ?? [])]) {
      assert.ok(!String(part).includes('\\'), `${agent.id} has no backslash in ${part}`);
      assert.ok(!/\.(exe|cmd|bat|ps1)$/i.test(String(part)), `${agent.id} names no shim: ${part}`);
    }
  }
});

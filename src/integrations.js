// Agent integration (contracts/agents.md): at install time, find the coding agents on the
// machine, print which were found and how, and register this package's MCP server in each
// agent's own global config. Everything here goes through the vendor's own CLI — `opencode mcp`,
// `claude mcp`, `codex mcp` — because the CLI is the authority on the file it owns; we only parse
// what it prints. Nothing is written when the entry is already ours, and an entry that differs is
// reported and left alone. Every command is a value the caller can inject, so a test never
// touches a real configuration.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

import { selectAgents } from './agents-select.js';

export const SERVER_NAME = 'codetriage';

// The server runs with the agent's working directory, which is the project the agent sits in:
// no path argument, so `slice` and `mcp` resolve against that directory.
export const SERVER_COMMAND = Object.freeze(['npx', '-y', '@funtomd/codetriage', 'mcp']);

export const AGENTS = Object.freeze([
  {
    id: 'opencode',
    label: 'opencode',
    cli: 'opencode',
    // The global config directory, and the one XDG asks for: on a machine that sets
    // XDG_CONFIG_HOME, opencode lives under it, exactly as its own CLI reads it.
    xdg: 'opencode',
    configDir: ['.config', 'opencode'],
    configFile: ['.config', 'opencode', 'opencode.jsonc'],
    add: ['mcp', 'add', SERVER_NAME, '--global', '--', ...SERVER_COMMAND],
    // `opencode mcp list` reads the project configuration, not the global one, and the CLI has no
    // `get` at all: the global file is read here, and an existing entry is reported, never modified.
    list: null,
    get: null,
  },
  {
    id: 'claude',
    label: 'Claude Code',
    cli: 'claude',
    // Claude Code keeps its own directory and ignores XDG, so it is never moved.
    xdg: null,
    configDir: ['.claude'],
    configFile: ['.claude.json'],
    add: ['mcp', 'add', SERVER_NAME, '-s', 'user', '--', ...SERVER_COMMAND],
    list: ['mcp', 'list'],
    get: ['mcp', 'get', SERVER_NAME],
  },
  {
    id: 'codex',
    label: 'Codex',
    cli: 'codex',
    // XDG_CONFIG_HOME/codex when the variable is set; its own ~/.codex otherwise, which is the
    // directory its CLI writes and reads on every platform.
    xdg: 'codex',
    configDir: ['.codex'],
    configFile: ['.codex', 'config.toml'],
    add: ['mcp', 'add', SERVER_NAME, '--', ...SERVER_COMMAND],
    list: ['mcp', 'list'],
    get: ['mcp', 'get', SERVER_NAME],
  },
]);

// The directory an agent's global configuration lives in: $XDG_CONFIG_HOME/<agent> when the
// variable is set and the agent honours it, the agent's own home-relative directory otherwise.
// The variable arrives through the env port, so a test sets it without touching the machine.
export function configRoot(runtime, agent, home, env = {}) {
  const xdg = typeof env?.XDG_CONFIG_HOME === 'string' ? env.XDG_CONFIG_HOME.trim() : '';
  // The XDG spec says a relative value is not a base directory: it is ignored, not expanded.
  const absolute = /^([A-Za-z]:[\\/]|\/)/.test(xdg);
  if (agent.xdg && absolute) return runtime.join(xdg, agent.xdg);
  return runtime.join(home, ...agent.configDir);
}

function configFileOf(runtime, agent, home, env = {}) {
  if (!agent.xdg) return runtime.join(home, ...agent.configFile);
  return runtime.join(configRoot(runtime, agent, home, env), agent.configFile[agent.configFile.length - 1]);
}

// A bare command name is not resolved through PATHEXT by Node, and on Windows the same tool is a
// .cmd or a .ps1 shim. Locate it once, prefer an executable or a .cmd over a PowerShell script, and
// run a .ps1 through PowerShell because Node cannot spawn it directly.
function resolveCli(runtime, cli) {
  const locator = runtime.sep === '\\' ? 'where' : 'which';
  let found;
  try {
    found = runtime.execFile(locator, [cli]);
  } catch {
    return cli;
  }
  if (!found || found.status !== 0) return cli;
  const paths = String(found.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return paths.find((entry) => /\.(exe|cmd|bat)$/i.test(entry)) ?? paths[0] ?? cli;
}

function invoke(runtime, cli, args, options) {
  const resolved = resolveCli(runtime, cli);
  if (/\.ps1$/i.test(resolved)) {
    return runtime.execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', resolved, ...args], options);
  }
  return runtime.execFile(resolved, args, options);
}

// The switch a person sets to keep a run from touching any agent config, used by CI and by an
// automated install. CODETRIAGE_SKIP_SETUP already skips the whole setup step, so it counts too.
export function integrationsSkipped(env = {}) {
  return env.CODETRIAGE_SKIP_SETUP === '1' || env.CODETRIAGE_SKIP_AGENTS === '1' || env.CI === 'true';
}

function homeOf(runtime, home) {
  return home ?? runtime.homedir?.() ?? os.homedir();
}

function onPath(runtime, cli) {
  try {
    return runtime.execFile(runtime.sep === '\\' ? 'where' : 'which', [cli]).status === 0;
  } catch {
    return false;
  }
}

// Which agents exist, and why: the executable on PATH, the configuration directory, or both.
export function detectAgents(runtime, options = {}) {
  const home = homeOf(runtime, options.home);
  return AGENTS.map((agent) => {
    const hasPath = onPath(runtime, agent.cli);
    const configDir = configRoot(runtime, agent, home, options.env);
    const hasConfig = runtime.exists(configDir);
    const via = hasPath && hasConfig ? 'PATH and config directory' : hasPath ? 'PATH' : hasConfig ? 'config directory' : null;
    return { agent, found: via !== null, via, configDir, cli: agent.cli };
  });
}

// What every agent was searched for, printed when none is found (and available to doctor).
export function searchedPaths(runtime, options = {}) {
  const home = homeOf(runtime, options.home);
  return AGENTS.map((agent) => ({
    label: agent.label,
    command: agent.cli,
    configDir: configRoot(runtime, agent, home, options.env),
    configFile: configFileOf(runtime, agent, home, options.env),
  }));
}

function parseGet(output, agent) {
  const text = String(output ?? '');
  if (agent.id === 'claude') {
    const command = text.match(/^\s*Command:\s*(.+)$/m)?.[1]?.trim();
    const args = text.match(/^\s*Args:\s*(.+)$/m)?.[1]?.trim();
    return command ? { command, args: args ?? '' } : null;
  }
  const command = text.match(/^\s*command:\s*(.+)$/m)?.[1]?.trim();
  const args = text.match(/^\s*args:\s*(.+)$/m)?.[1]?.trim();
  return command ? { command, args: args ?? '' } : null;
}

// Our entry, normalised to one line, so two spellings of the same command compare equal.
function expectedEntry() {
  return SERVER_COMMAND.join(' ');
}

function isOurs(entry) {
  if (!entry) return false;
  const actual = `${entry.command} ${entry.args}`.replace(/\s+/g, ' ').trim();
  return actual === expectedEntry();
}

// JSONC is legal in the file the CLI writes, so a commented-out entry must not read as present:
// strip the comments that sit outside a string before the text is parsed.
function stripComments(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      out += char;
      if (char === '\\') {
        out += text[i + 1] ?? '';
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      out += char;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
      out += ' ';
    } else {
      out += char;
    }
  }
  return out;
}

// A real entry nests objects and arrays an entry may carry (`env`, per-server options), so the
// presence test walks the parsed `mcp` object for the key; only the key's existence counts.
function hasServerEntry(node) {
  if (!node || typeof node !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(node, SERVER_NAME)) return true;
  return Object.values(node).some((value) => hasServerEntry(value));
}

// The state of one agent: absent, ours, or different (with what it says), and whether the read
// itself failed, which is never treated as "absent" — a failed read must not cause a write.
export function agentState(runtime, agent, options = {}) {
  const home = homeOf(runtime, options.home);
  const run = (args) => invoke(runtime, agent.cli, args, { cwd: options.cwd ?? home });

  // An agent whose CLI cannot report its servers: read the global file the CLI writes.
  if (!agent.list) {
    const file = configFileOf(runtime, agent, home, options.env);
    if (!runtime.exists(file)) return { state: 'absent', detail: 'no global configuration file' };
    let text;
    try {
      text = String(runtime.readText(file) ?? '');
    } catch {
      // EACCES, or a path that is a directory: a failed read is not a fact to write over.
      return { state: 'unknown', detail: `\`${file}\` could not be read` };
    }
    let config;
    try {
      config = JSON.parse(stripComments(text));
    } catch (error) {
      // A file we cannot parse is not an empty file: answering absent would write over it.
      return { state: 'unknown', detail: `\`${file}\` could not be parsed: ${error.message}` };
    }
    if (!hasServerEntry(config?.mcp)) return { state: 'absent', detail: 'not configured' };
    return { state: 'present', detail: `configured in ${file}; this CLI cannot read the entry back, so it was not touched` };
  }

  const listed = run(agent.list);
  const listing = String(listed.stdout ?? '');
  const empty = /no mcp servers|no servers configured/i.test(listing);
  // A non-zero exit is a failed read whatever it printed, unless it printed its own "no servers".
  if (listed.status !== 0 && !empty) {
    return { state: 'unknown', detail: `\`${agent.cli} ${agent.list.join(' ')}\` exited with ${listed.status}` };
  }
  const present = !empty && new RegExp(`(^|\\s)${SERVER_NAME}(\\s|$|:)`, 'm').test(listing);
  if (!present) return { state: 'absent', detail: 'not configured' };
  if (!agent.get) {
    return { state: 'present', detail: 'configured; this CLI cannot read the entry back, so it was not touched' };
  }
  const got = run(agent.get);
  if (got.status !== 0) {
    return { state: 'present', detail: 'configured; the entry could not be read back, so it was not touched' };
  }
  const entry = parseGet(got.stdout, agent);
  if (isOurs(entry)) return { state: 'ours', detail: `${expectedEntry()}` };
  const actual = entry ? `${entry.command} ${entry.args}`.replace(/\s+/g, ' ').trim() : 'unreadable';
  return { state: 'different', detail: `expected \`${expectedEntry()}\`, found \`${actual}\`` };
}

// Register where it is absent; report where it differs or is already there. Returns one result
// per agent and never throws: a failure is a result, because the run always exits 0.
// `selection` (from the picker or `--agents`) narrows the targets to those ids and never falls
// back to the opencode default: an agent the person left unchecked is not written to.
export function registerAgents(runtime, options = {}) {
  const home = homeOf(runtime, options.home);
  const detected = options.detected ?? detectAgents(runtime, { home, env: options.env });
  const found = detected.filter((entry) => entry.found);

  // Decision from grilling: with no agent found, the opencode integration is installed anyway
  // rather than failing, because it is the agent this house runs and the CLI reports its own
  // absence if it is not there.
  const targets = Array.isArray(options.selection)
    ? found.filter((entry) => options.selection.includes(entry.agent.id))
    : found.length > 0
      ? found
      : detected.filter((entry) => entry.agent.id === 'opencode');

  return targets.map((entry) => {
    const before = agentState(runtime, entry.agent, { home, cwd: home, env: options.env });
    if (before.state === 'ours' || before.state === 'present') {
      return { ...entry, action: 'already', detail: before.detail };
    }
    if (before.state === 'different') {
      return { ...entry, action: 'skipped', detail: before.detail };
    }
    if (before.state === 'unknown') {
      return { ...entry, action: 'skipped', detail: before.detail };
    }
    const added = invoke(runtime, entry.agent.cli, entry.agent.add, { cwd: home });
    if (added.status !== 0) {
      const why = String(added.stderr || added.stdout || '').trim().split(/\r?\n/).filter(Boolean)[0] ?? `exit ${added.status}`;
      return { ...entry, action: 'failed', detail: `\`${entry.agent.cli} ${entry.agent.add.join(' ')}\` failed: ${why}` };
    }
    const after = agentState(runtime, entry.agent, { home, cwd: home, env: options.env });
    if (after.state === 'absent') {
      return { ...entry, action: 'failed', detail: 'the CLI reported success but the server is still not listed' };
    }
    return { ...entry, action: 'registered', detail: expectedEntry() };
  });
}

function row(result) {
  const say = {
    registered: () => `MCP tool registered: ${result.detail}`,
    already: () => `MCP tool already registered; nothing written (${result.detail})`,
    skipped: () => `MCP tool left alone: ${result.detail}`,
    failed: () => `MCP tool registration failed: ${result.detail}`,
  }[result.action];
  return `${result.agent.label} (found via ${result.via}) — ${say()}`;
}

// What an agent picks the tool up from beside the server entry: one skill per agent, plus the
// slash commands only opencode discovers (`~/.config/opencode/commands/<name>.md`). Claude Code
// and Codex read the skill and have no command directory on this version, so nothing is written
// there. The text is bundled with the package, and read only when the step actually runs.
const BUNDLED = Object.freeze({
  skill: fileURLToPath(new URL('../assets/skills/codetriage/SKILL.md', import.meta.url)),
  command: fileURLToPath(new URL('../assets/commands/codetriage.md', import.meta.url)),
  refresh: fileURLToPath(new URL('../assets/commands/codetriage-refresh.md', import.meta.url)),
});

const bundledText = (kind) => readFileSync(BUNDLED[kind], 'utf8');

// The record of the files this package wrote: one row per absolute path, holding the sha256 of the
// bytes written and the version that wrote them. It lives beside the setup decline marker, in the
// user cache, because it is per-machine state and never part of the scanned repository.
const MANIFEST_NAME = 'installed-files.json';

// The version this run installs. package.json is always in the tarball, but a read that fails must
// cost an "unknown" row, never the install step.
const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'))?.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
})();

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

const manifestRow = (text) => ({ sha256: sha256(text), version: PACKAGE_VERSION });

// A row written by `--adopt-assets`: the bytes were found on disk, not written by this run, so the
// version that recorded them says so. Same three keys, no schema change.
const adoptedRow = (text) => ({ sha256: sha256(text), version: `${PACKAGE_VERSION} (adopted)` });

const managedKey = (runtime, file) => (typeof runtime.resolve === 'function' ? runtime.resolve(file) : file);

function manifestFile(runtime) {
  return runtime.join(runtime.cacheDir(), MANIFEST_NAME);
}

// The recorded rows, keyed by absolute path. A manifest that cannot be read or parsed yields no
// rows: every file then reads as a person's file, which is the safe answer and never a write.
function readManifest(runtime) {
  try {
    const file = manifestFile(runtime);
    if (!runtime.exists(file)) return {};
    const parsed = JSON.parse(String(runtime.readText(file) ?? ''));
    return parsed?.files && typeof parsed.files === 'object' ? parsed.files : {};
  } catch {
    return {};
  }
}

// Writes the whole record and answers whether it landed. A failed save leaves the previous file in
// place, so what is on disk always describes files that really were written; the caller reports the
// loss once and the run finishes regardless.
function saveManifest(runtime, files) {
  try {
    runtime.mkdirp(runtime.cacheDir());
    runtime.writeText(manifestFile(runtime), `${JSON.stringify({ files }, null, 2)}\n`);
    return true;
  } catch {
    return false;
  }
}

export function assetTargets(runtime, agent, home, env = {}) {
  const root = configRoot(runtime, agent, home, env);
  const targets = [{ kind: 'skill', label: `skill ${SERVER_NAME}`, path: runtime.join(root, 'skills', SERVER_NAME, 'SKILL.md') }];
  if (agent.id === 'opencode') {
    targets.push({ kind: 'command', label: `command /${SERVER_NAME}`, path: runtime.join(root, 'commands', `${SERVER_NAME}.md`) });
    targets.push({
      kind: 'refresh',
      label: `command /${SERVER_NAME}-refresh`,
      path: runtime.join(root, 'commands', `${SERVER_NAME}-refresh.md`),
    });
  }
  return targets;
}

// A file is ours to replace only while it still holds the bytes this package wrote: the manifest
// remembers that hash, so an untouched file from an older version is updated, an edited one is left
// alone, and a file with no row at all (written before the record existed, or by hand) is a
// person's file. Nothing is ever removed, and a failed read never causes a write. `recorded` is the
// manifest row for this path, and `row` comes back only when the recorded state has to change.
// The residual case this refuses to resolve: a file was written but its row was lost (the run died
// before saving it, or the cache was unwritable) and a different version runs next — a lost row and
// a person's edit are then the same bytes, so the file is left alone as unrecorded.
export function installAsset(runtime, target, text, recorded) {
  if (runtime.exists(target.path)) {
    let current;
    try {
      current = String(runtime.readText(target.path) ?? '');
    } catch {
      return { ...target, action: 'skipped', detail: `${target.path} could not be read` };
    }
    if (current === text) {
      // Byte-identical, so ours; a stale or missing row is healed rather than reported.
      return { ...target, action: 'already', detail: target.path, row: recorded?.sha256 === sha256(current) ? null : manifestRow(text) };
    }
    if (recorded?.sha256 !== sha256(current)) {
      return {
        ...target,
        action: 'skipped',
        detail: recorded
          ? `${target.path} differs; it was edited after it was installed, so it was not replaced`
          : `${target.path} differs, and no earlier version recorded writing it; if you installed an earlier version and never edited these files, run \`codetriage setup --adopt-assets\` once and later updates become automatic`,
      };
    }
    try {
      runtime.writeText(target.path, text);
    } catch (error) {
      return { ...target, action: 'failed', detail: `${target.path}: ${error?.message ?? error}` };
    }
    return { ...target, action: 'updated', detail: target.path, row: manifestRow(text) };
  }
  try {
    runtime.mkdirp(runtime.dirname(target.path));
    runtime.writeText(target.path, text);
  } catch (error) {
    return { ...target, action: 'failed', detail: `${target.path}: ${error?.message ?? error}` };
  }
  return { ...target, action: 'installed', detail: target.path, row: manifestRow(text) };
}

// The one-time repair for a file written by a version that kept no record: its current bytes become
// its record, so the next version may update it like any other file of ours. No file is written. A
// file that already has a row is left exactly as it is; a missing file returns null, so the normal
// install creates it and records it.
export function adoptAsset(runtime, target, recorded) {
  if (recorded) return { ...target, action: 'already', detail: target.path };
  if (!runtime.exists(target.path)) return null;
  let current;
  try {
    current = String(runtime.readText(target.path) ?? '');
  } catch {
    return null;
  }
  return { ...target, action: 'adopted', detail: target.path, row: adoptedRow(current) };
}

function assetRow(agent, asset) {
  const say = {
    installed: () => `${asset.label} installed: ${asset.detail}`,
    updated: () => `${asset.label} updated: ${asset.detail}`,
    adopted: () => `${asset.label} adopted: ${asset.detail} (recorded at its current bytes, nothing written)`,
    already: () => `${asset.label} already installed; nothing written (${asset.detail})`,
    skipped: () => `${asset.label} left alone: ${asset.detail}`,
    failed: () => `${asset.label} could not be installed: ${asset.detail}`,
  }[asset.action];
  return `${agent.label} — ${say()}`;
}

// The install-time step: print what was found, ask which agents should get the server when a
// person is at the terminal, then register. Silent about failures it cannot fix, always returns
// 0. `dryRun` prints the plan without writing, which is what CI and the skip switch get.
// `agents` is either a list of ids (`--agents`, which skips the question) or absent, in which
// case an interactive run asks and every other run keeps the old behaviour of taking them all.
export async function installIntegrations({ runtime, env = {}, stdout, stderr = process.stderr, home, dryRun = false, adoptAssets = false, isTTY = false, agents: chosen, select, stdin } = {}) {
  const write = (line) => stdout.write(`codetriage: ${line}\n`);
  const note = (line) => stderr.write(`codetriage: ${line}\n`);
  const skipped = integrationsSkipped(env);
  const resolvedHome = homeOf(runtime, home);
  const detected = detectAgents(runtime, { home: resolvedHome, env });
  const found = detected.filter((entry) => entry.found);

  if (found.length === 0) {
    write('no coding agent found on this machine; searched:');
    for (const entry of searchedPaths(runtime, { home: resolvedHome, env })) {
      write(`  ${entry.label}: \`${entry.command} --version\` on PATH, or the directory ${entry.configDir}`);
    }
    if (!Array.isArray(chosen)) write('installing the opencode integration by default');
  } else {
    for (const entry of detected) {
      write(`${entry.agent.label}: ${entry.found ? `found via ${entry.via}` : 'not found'}`);
    }
  }

  if (skipped) {
    write('agent integration skipped (CODETRIAGE_SKIP_AGENTS, CODETRIAGE_SKIP_SETUP or CI)');
    return { results: [], assets: [], skipped: true };
  }
  if (dryRun) {
    write('dry run: no agent configuration was written');
    return { results: [], assets: [], skipped: true };
  }

  let selection = Array.isArray(chosen) ? chosen : null;
  if (selection === null) {
    // The question needs something to check and a person at a terminal: a real TTY on stdin (not
    // merely a caller's claim), no CI, and no CODETRIAGE_YES. Anything else keeps the old
    // behaviour of taking every agent found, and says so on stderr so stdout stays what it always
    // was. With nothing detected there is nothing to check, so opencode stays the default and the
    // line printed above already said so.
    if (found.length > 0 && isTTY && stdin?.isTTY === true && env.CI !== 'true' && env.CODETRIAGE_YES !== '1') {
      const ask = select ?? selectAgents;
      const picked = await ask({
        items: found.map((entry) => ({ id: entry.agent.id, label: entry.agent.label, via: entry.via })),
        stdin,
        stdout,
      });
      if (picked.aborted) {
        write('cancelled — no agent configuration was written');
        return { results: [], assets: [], skipped: false, aborted: true };
      }
      selection = picked.ids;
    } else if (found.length > 0) {
      const why = env.CODETRIAGE_YES === '1' ? 'CODETRIAGE_YES=1' : 'stdin is not a TTY';
      note(`no question (${why}) — every agent found is selected`);
    }
  }

  const text = { skill: bundledText('skill'), command: bundledText('command'), refresh: bundledText('refresh') };
  const results = registerAgents(runtime, { home: resolvedHome, detected, selection, env });
  if (selection !== null && results.length === 0) {
    write(selection.length === 0 ? 'nothing selected — no agent configuration was written' : 'no selected agent is installed on this machine — nothing was written');
  }
  for (const result of results) write(row(result));

  // The skill and the command land in the same step as the server entry, for the same agents:
  // a registration that failed for the CLI leaves the agent's skill in place, because the skill
  // is what a person sees in the agent, and reporting it is the point.
  const files = readManifest(runtime);
  let saveFailure = null;
  const assets = [];
  for (const result of results) {
    for (const target of assetTargets(runtime, result.agent, resolvedHome, env)) {
      const key = managedKey(runtime, target.path);
      const { row: entry, ...asset } = (adoptAssets ? adoptAsset(runtime, target, files[key]) : null)
        ?? installAsset(runtime, target, text[target.kind], files[key]);
      if (entry) {
        files[key] = entry;
        // Saved with the write it describes, never once at the end: a run that dies before its next
        // file has still recorded every file it finished. (One extra save per file is cheap, and a
        // crash can then only lose the row for a file written microseconds before.)
        if (!saveManifest(runtime, files) && saveFailure === null) saveFailure = manifestFile(runtime);
      }
      assets.push({ agent: result.agent.id, ...asset });
      write(assetRow(result.agent, asset));
    }
  }
  if (saveFailure !== null) {
    note(`could not record the installed files in ${saveFailure}; a later version will then leave them alone`);
  }
  return { results, assets, skipped: false };
}

// What `doctor` says about each agent: found how, and whether the MCP tool is registered there.
export function agentRows(runtime, options = {}) {
  const home = homeOf(runtime, options.home);
  return detectAgents(runtime, { home, env: options.env }).map((entry) => {
    const state = entry.found ? agentState(runtime, entry.agent, { home, cwd: home, env: options.env }) : { state: 'absent', detail: 'not installed' };
    const registered = state.state === 'ours' || state.state === 'present';
    return {
      tool: entry.agent.label,
      provides: `MCP tool (\`${SERVER_NAME}\`), ${entry.found ? `found via ${entry.via}` : 'not found'}`,
      present: registered,
      remediation: entry.found ? 'run `codetriage setup` to register it' : `install ${entry.agent.label}, or set CODETRIAGE_SKIP_AGENTS=1`,
    };
  });
}

// The skill and the opencode command are installed in the same step as the MCP entry: one skill
// per selected agent, one command file for opencode only, created when absent, byte-identical on
// a second run, reported and left alone when a person's file differs. The fake home is an
// in-memory map, so nothing here touches a real configuration.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installIntegrations } from '../src/integrations.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

const HOME = 'C:/home';
const SKILL = `${HOME}/.config/opencode/skills/codetriage/SKILL.md`;
const COMMAND = `${HOME}/.config/opencode/commands/codetriage.md`;
const CLAUDE_SKILL = `${HOME}/.claude/skills/codetriage/SKILL.md`;
const CODEX_SKILL = `${HOME}/.codex/skills/codetriage/SKILL.md`;

const shipped = (file) => readFileSync(new URL(`../assets/${file}`, import.meta.url), 'utf8');

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

// A fake home: the three config roots hang under HOME and every file the step writes is a row
// in `files`, so a second run can be checked byte for byte.
function memoryRuntime({ path = { opencode: true, claude: true, codex: true }, agents = {}, files = new Map() } = {}) {
  const base = makeRuntime({ where: path, agents: { opencode: 'absent', claude: 'absent', codex: 'absent', ...agents } });
  const norm = (target) => String(target).replace(/\\/g, '/');
  const dirs = [];
  let writes = 0;
  return {
    ...base,
    files,
    dirs,
    get writes() { return writes; },
    exists: (target) => files.has(norm(target)) || base.exists(target),
    readText: (target) => (files.has(norm(target)) ? files.get(norm(target)) : base.readText(target)),
    writeText: (target, text) => { writes += 1; files.set(norm(target), text); },
    mkdirp: (target) => { dirs.push(norm(target)); },
  };
}

async function install(runtime, options = {}) {
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME, ...options });
  return { result, stdout };
}

test('the skill lands for every selected agent, the command only for opencode', async () => {
  const runtime = memoryRuntime();
  const { result, stdout } = await install(runtime);

  assert.equal(runtime.files.get(SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.equal(runtime.files.get(CLAUDE_SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.equal(runtime.files.get(CODEX_SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.equal(runtime.files.get(COMMAND), shipped('commands/codetriage.md'));

  assert.ok(!runtime.files.has(`${HOME}/.claude/commands/codetriage.md`), 'claude gets no command file');
  assert.ok(!runtime.files.has(`${HOME}/.codex/commands/codetriage.md`), 'codex gets no command file');

  assert.deepEqual(result.assets.filter((entry) => entry.action === 'installed').map((entry) => entry.kind), ['skill', 'command', 'skill', 'skill']);
  assert.match(stdout.text, /opencode — skill codetriage installed: .*skills[\\/]codetriage[\\/]SKILL\.md/);
  assert.match(stdout.text, /opencode — command \/codetriage installed: .*commands[\\/]codetriage\.md/);
  assert.match(stdout.text, /Claude Code — skill codetriage installed/);
  assert.match(stdout.text, /Codex — skill codetriage installed/);
});

test('the shipped command routes by argument shape and names the graph sources', () => {
  // The tool's own enum, verbatim from src/consumers/mcp.js:25.
  const reports = ['files', 'file', 'deps', 'cycles', 'duplicates', 'summary', 'all'];
  const command = shipped('commands/codetriage.md');
  // Prose is checked by content, not by behaviour: a dropped clause must turn this test red.
  const flat = command.replace(/\s+/g, ' ').trim();

  assert.ok(
    flat.includes(
      'When `$ARGUMENTS` names one file (a path naming a single file in the slice, e.g. `src/api/users.ts`), call `report: "file"` with that `path`, and `report: "deps"` with the same `path` when the question is how to untangle it — `deps` needs `path` too.',
    ),
    'one file routes to file and deps',
  );
  assert.ok(
    flat.includes(
      'When `$ARGUMENTS` names a directory or a prefix (e.g. `src`, `src/modules`), call `report: "files"` with `path` set to that prefix, and `report: "summary"` with the same `path`.',
    ),
    'a subtree routes to files and summary, never file or deps',
  );
  assert.ok(
    flat.includes(
      'call `report: "cycles"` on your own whenever the question is about the dependency graph, a tangle or what imports what.',
    ),
    'a graph question routes to cycles',
  );
  assert.ok(
    flat.includes(
      'Cuts come only from `report: "cycles"` and `report: "deps"`, and those two also carry the full edge list of a cycle. `report: "file"` carries the file\'s `imports`/`importedBy` — capped, with the true totals — and its cycle as `{kind, members}`: no cuts. `report: "all"` is every row as `metrics.ndjson` writes it: no edges, no score.',
    ),
    'the sources clause names where cuts and full cycle edges come from, and what file and all carry',
  );
  assert.ok(
    !/cuts[^.]{0,80}`report: "file"`/i.test(flat),
    'report file is not claimed as a source of cuts',
  );

  const named = [...command.matchAll(/report: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(named.length > 0, 'the command names a report at all');
  for (const report of named) {
    assert.ok(reports.includes(report), `the command names report "${report}", which src/consumers/mcp.js:25 does not define`);
  }
});

test('the parent directories are created, including one the agent did not have', async () => {
  const runtime = memoryRuntime();
  await install(runtime);
  assert.ok(runtime.dirs.some((dir) => dir.endsWith('/.config/opencode/commands')), 'the commands directory is created');
  assert.ok(runtime.dirs.some((dir) => dir.endsWith('/.config/opencode/skills/codetriage')), 'the skill directory is created');
});

test('a second run writes no byte and says the files are already ours', async () => {
  const runtime = memoryRuntime();
  await install(runtime);
  const after = runtime.writes;

  const { result, stdout } = await install(runtime);
  assert.equal(runtime.writes, after, 'nothing was written the second time');
  assert.deepEqual(result.assets.map((entry) => entry.action), ['already', 'already', 'already', 'already']);
  assert.match(stdout.text, /skill codetriage already installed; nothing written/);
});

test('a file a person wrote is reported and left alone', async () => {
  const runtime = memoryRuntime({ files: new Map([[SKILL, 'my own skill\n']]) });
  const { result, stdout } = await install(runtime);

  const skill = result.assets.find((entry) => entry.kind === 'skill' && entry.agent === 'opencode');
  assert.equal(skill.action, 'skipped');
  assert.equal(runtime.files.get(SKILL), 'my own skill\n', 'the file is not overwritten');
  assert.match(stdout.text, /opencode — skill codetriage left alone: .*differs/);
  assert.equal(runtime.files.get(COMMAND), shipped('commands/codetriage.md'), 'the other files are still installed');
});

test('only the selected agents get a skill, and unselected roots stay empty', async () => {
  const runtime = memoryRuntime();
  const { result } = await install(runtime, { agents: ['codex'] });
  assert.deepEqual([...runtime.files.keys()], [CODEX_SKILL]);
  assert.deepEqual(result.assets.map((entry) => entry.agent), ['codex']);
});

test('a skipped or dry run writes no asset at all', async () => {
  for (const options of [{ env: { CI: 'true' } }, { dryRun: true }]) {
    const runtime = memoryRuntime();
    await install(runtime, options);
    assert.equal(runtime.files.size, 0, JSON.stringify(options));
  }
});

test('an aborted picker writes neither the server entry nor an asset', async () => {
  const runtime = memoryRuntime();
  const stdout = sink();
  const result = await installIntegrations({
    runtime,
    env: {},
    stdout,
    stderr: sink(),
    home: HOME,
    isTTY: true,
    stdin: { isTTY: true },
    select: async () => ({ ids: [], aborted: true }),
  });
  assert.equal(runtime.files.size, 0);
  assert.deepEqual(result.assets, []);
});

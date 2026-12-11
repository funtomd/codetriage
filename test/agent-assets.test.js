// The skill and the opencode commands are installed in the same step as the MCP entry: one skill
// per selected agent, two command files for opencode only, created when absent, byte-identical on
// a second run, reported and left alone when a person's file differs. The fake home is an
// in-memory map, so nothing here touches a real configuration.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installIntegrations } from '../src/integrations.js';
import { makeMemoryRuntime } from './fixtures/fake-runtime.js';

const HOME = 'C:/home';
const SKILL = `${HOME}/.config/opencode/skills/codetriage/SKILL.md`;
const COMMAND = `${HOME}/.config/opencode/commands/codetriage.md`;
const REFRESH = `${HOME}/.config/opencode/commands/codetriage-refresh.md`;
const CLAUDE_SKILL = `${HOME}/.claude/skills/codetriage/SKILL.md`;
const CODEX_SKILL = `${HOME}/.codex/skills/codetriage/SKILL.md`;

const shipped = (file) => readFileSync(new URL(`../assets/${file}`, import.meta.url), 'utf8');

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

async function install(runtime, options = {}) {
  const stdout = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME, ...options });
  return { result, stdout };
}

test('the skill lands for every selected agent, the command only for opencode', async () => {
  const runtime = makeMemoryRuntime();
  const { result, stdout } = await install(runtime);

  assert.equal(runtime.files.get(SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.equal(runtime.files.get(CLAUDE_SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.equal(runtime.files.get(CODEX_SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.equal(runtime.files.get(COMMAND), shipped('commands/codetriage.md'));
  assert.equal(runtime.files.get(REFRESH), shipped('commands/codetriage-refresh.md'));

  assert.ok(!runtime.files.has(`${HOME}/.claude/commands/codetriage.md`), 'claude gets no command file');
  assert.ok(!runtime.files.has(`${HOME}/.claude/commands/codetriage-refresh.md`), 'claude gets no refresh command');
  assert.ok(!runtime.files.has(`${HOME}/.codex/commands/codetriage.md`), 'codex gets no command file');
  assert.ok(!runtime.files.has(`${HOME}/.codex/commands/codetriage-refresh.md`), 'codex gets no refresh command');

  assert.deepEqual(result.assets.filter((entry) => entry.action === 'installed').map((entry) => entry.kind), ['skill', 'command', 'refresh', 'skill', 'skill']);
  assert.match(stdout.text, /opencode — skill codetriage installed: .*skills[\\/]codetriage[\\/]SKILL\.md/);
  assert.match(stdout.text, /opencode — command \/codetriage installed: .*commands[\\/]codetriage\.md/);
  assert.match(stdout.text, /opencode — command \/codetriage-refresh installed: .*commands[\\/]codetriage-refresh\.md/);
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
      'When `$ARGUMENTS` names one file (a path naming a single file in the slice, e.g. `src/api/users.ts`), call `report: "file"` with that `path`, and `report: "deps"` with the same `path` when the question is how to untangle it or who imports this file / what it imports — `deps` needs `path` too.',
    ),
    'one file routes to file, and to deps for untangling or for who imports it / what it imports',
  );
  assert.ok(
    flat.includes(
      'Both answer both directions: `imports` and `importedBy` stop at 50 paths with the true totals beside them in `importsTotal` and `importedByTotal`, so quote the total and never present a truncated list as every importer or every import.',
    ),
    'the one-file clause says the lists stop at 50 with the totals beside them',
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
      'When the question is what is duplicated, call `report: "duplicates"`, with `path` set to that prefix when the question names an area (`duplicates` keeps a pair when either file of it is under the prefix). It returns every clone pair with both paths and their line ranges, plus lines and tokens, never only a count: quote the pairs — file, line range, lines and tokens — not just how many there are.',
    ),
    'a duplication question routes to duplicates with path for an area, and the answer quotes pairs, not a count',
  );
  assert.ok(
    flat.includes(
      'call exactly that report over the whole repository, with no `path`, except `duplicates`: naming it still means the duplicates report, but call it with `path` set to the area the person named, and when the whole repository is genuinely wanted, say the answer is about 400 KB and quote the pairs selectively instead of dumping them.',
    ),
    'naming duplicates as a report still narrows it with path, or warns about the ~400 KB and quotes selectively',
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

test('the shipped refresh command names both routes in order and refuses invented numbers', () => {
  const flat = shipped('commands/codetriage-refresh.md').replace(/\s+/g, ' ').trim();

  assert.ok(
    flat.includes(
      'call the `codetriage` MCP tool with `fresh: true` and any `report` (`summary` is the cheapest)',
    ),
    'fresh answers in the chat are `fresh: true` on any report, summary the cheapest',
  );
  assert.ok(
    flat.includes('run `npx -y @funtomd/codetriage slice` in the working directory'),
    'the files on disk come from `slice` in the working directory',
  );
  assert.ok(
    flat.includes('When both are wanted, do them in that order: fresh answers first, then the files.'),
    'the two are wanted in that order',
  );
  assert.ok(
    flat.includes('Never invent a number, and never read a `null` field as zero.'),
    'the command forbids an invented number and a null read as zero',
  );
});

test('the shipped skill says duplicates answers pairs, not a count', () => {
  const skill = shipped('skills/codetriage/SKILL.md');
  const flat = skill.replace(/\s+/g, ' ').trim();

  assert.ok(
    flat.includes(
      'and `report: "duplicates"` answers every clone pair with both paths and their line ranges, never only a count; `path` narrows `duplicates` to a subtree',
    ),
    'the skill says duplicates returns pairs with both paths and line ranges, and that path narrows it',
  );
});

test('the parent directories are created, including one the agent did not have', async () => {
  const runtime = makeMemoryRuntime();
  await install(runtime);
  assert.ok(runtime.dirs.some((dir) => dir.endsWith('/.config/opencode/commands')), 'the commands directory is created');
  assert.ok(runtime.dirs.some((dir) => dir.endsWith('/.config/opencode/skills/codetriage')), 'the skill directory is created');
});

test('a second run writes no byte and says the files are already ours', async () => {
  const runtime = makeMemoryRuntime();
  await install(runtime);
  const after = runtime.writes;

  const { result, stdout } = await install(runtime);
  assert.equal(runtime.writes, after, 'nothing was written the second time');
  assert.deepEqual(result.assets.map((entry) => entry.action), ['already', 'already', 'already', 'already', 'already']);
  assert.match(stdout.text, /command \/codetriage-refresh already installed; nothing written/);
  assert.match(stdout.text, /skill codetriage already installed; nothing written/);
});

test('a file a person wrote is reported and left alone', async () => {
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, 'my own skill\n']]) });
  const { result, stdout } = await install(runtime);

  const skill = result.assets.find((entry) => entry.kind === 'skill' && entry.agent === 'opencode');
  assert.equal(skill.action, 'skipped');
  assert.equal(runtime.files.get(SKILL), 'my own skill\n', 'the file is not overwritten');
  assert.match(stdout.text, /opencode — skill codetriage left alone: .*differs/);
  assert.equal(runtime.files.get(COMMAND), shipped('commands/codetriage.md'), 'the other files are still installed');
});

test('the refresh command is a second opencode file, labelled /codetriage-refresh', async () => {
  const runtime = makeMemoryRuntime();
  const { result } = await install(runtime);

  const refresh = result.assets.find((entry) => entry.kind === 'refresh');
  assert.equal(refresh.agent, 'opencode');
  assert.equal(refresh.label, 'command /codetriage-refresh');
  assert.notEqual(runtime.files.get(REFRESH), runtime.files.get(COMMAND), 'the two commands are separate files');
});

test("a person's own refresh command is reported and left alone", async () => {
  const runtime = makeMemoryRuntime({ files: new Map([[REFRESH, 'my own refresh\n']]) });
  const { result, stdout } = await install(runtime);

  const refresh = result.assets.find((entry) => entry.kind === 'refresh' && entry.agent === 'opencode');
  assert.equal(refresh.action, 'skipped');
  assert.equal(runtime.files.get(REFRESH), 'my own refresh\n', 'the file is not overwritten');
  assert.match(stdout.text, /opencode — command \/codetriage-refresh left alone: .*differs/);
  assert.equal(runtime.files.get(COMMAND), shipped('commands/codetriage.md'), 'the other command is still installed');
});

test('only the selected agents get a skill, and unselected roots stay empty', async () => {
  const runtime = makeMemoryRuntime();
  const { result } = await install(runtime, { agents: ['codex'] });
  assert.ok(runtime.files.has(CODEX_SKILL), 'the selected agent got its skill');
  assert.ok(!runtime.files.has(SKILL), 'an unselected opencode root stays empty');
  assert.ok(!runtime.files.has(COMMAND));
  assert.ok(!runtime.files.has(REFRESH));
  assert.ok(!runtime.files.has(CLAUDE_SKILL));
  assert.deepEqual(result.assets.map((entry) => entry.agent), ['codex']);
});

test('a skipped or dry run writes no asset at all', async () => {
  for (const options of [{ env: { CI: 'true' } }, { dryRun: true }]) {
    const runtime = makeMemoryRuntime();
    await install(runtime, options);
    assert.equal(runtime.files.size, 0, JSON.stringify(options));
  }
});

test('an aborted picker writes neither the server entry nor an asset', async () => {
  const runtime = makeMemoryRuntime();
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

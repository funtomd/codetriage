// Files this package writes (the skill and the opencode command) are ours to update, but only
// while they still hold the bytes we wrote: a small manifest in the user cache remembers the sha256
// of every file created, so an untouched file from an older version is replaced on the next setup,
// an edited one is left alone, and a file written before the record existed is a person's file.
// The fake home and the fake cache are both in memory, so nothing here touches a real machine.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { installAsset, installIntegrations } from '../src/integrations.js';
import { makeMemoryRuntime } from './fixtures/fake-runtime.js';

const HOME = 'C:/home';
const CACHE = 'C:/cache/codetriage';
const MANIFEST = `${CACHE}/installed-files.json`;
const SKILL = `${HOME}/.config/opencode/skills/codetriage/SKILL.md`;
const COMMAND = `${HOME}/.config/opencode/commands/codetriage.md`;
const REFRESH = `${HOME}/.config/opencode/commands/codetriage-refresh.md`;
const CLAUDE_SKILL = `${HOME}/.claude/skills/codetriage/SKILL.md`;
const CODEX_SKILL = `${HOME}/.codex/skills/codetriage/SKILL.md`;

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const shipped = (file) => readFileSync(new URL(`../assets/${file}`, import.meta.url), 'utf8');
const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

// The manifest is keyed by absolute path; the fake files map is keyed by the same path normalised.
const key = (file) => path.resolve(file);
const norm = (file) => String(file).replace(/\\/g, '/');
const manifestOf = (runtime) => JSON.parse(runtime.files.get(MANIFEST));

function sink() {
  let text = '';
  return { write(chunk) { text += chunk; return true; }, get text() { return text; } };
}

async function installAll(runtime, options = {}) {
  const stdout = sink();
  const stderr = sink();
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr, home: HOME, ...options });
  return { result, stdout, stderr };
}

const asset = (result, agent, kind) => result.assets.find((entry) => entry.agent === agent && entry.kind === kind);

test('a file this package wrote is created, recorded, and replaced when the packaged text changes', () => {
  const runtime = makeMemoryRuntime();
  const target = { kind: 'skill', label: 'skill codetriage', path: SKILL };

  const first = installAsset(runtime, target, 'version one\n', undefined);
  assert.equal(first.action, 'installed');
  assert.equal(runtime.files.get(SKILL), 'version one\n');
  assert.deepEqual(first.row, { sha256: sha('version one\n'), version: VERSION }, 'the manifest holds the hash we wrote and the version');

  // The next package version ships a different skill: the recorded hash still matches the file, so
  // the file is ours and is replaced.
  const second = installAsset(runtime, target, 'version two\n', first.row);
  assert.equal(second.action, 'updated');
  assert.equal(runtime.files.get(SKILL), 'version two\n', 'the untouched file was replaced');
  assert.deepEqual(second.row, { sha256: sha('version two\n'), version: VERSION });
});

test('the install records every file it creates under the user cache, keyed by absolute path', async () => {
  const runtime = makeMemoryRuntime();
  await installAll(runtime);

  const { files } = manifestOf(runtime);
  // Which packaged text each path is written from.
  const sources = {
    [SKILL]: 'skills/codetriage/SKILL.md',
    [COMMAND]: 'commands/codetriage.md',
    [REFRESH]: 'commands/codetriage-refresh.md',
    [CLAUDE_SKILL]: 'skills/codetriage/SKILL.md',
    [CODEX_SKILL]: 'skills/codetriage/SKILL.md',
  };
  assert.deepEqual(Object.keys(files).sort(), Object.keys(sources).map(key).sort());
  for (const [file, source] of Object.entries(sources)) {
    assert.deepEqual(files[key(file)], { sha256: sha(shipped(source)), version: VERSION });
  }
});

test('an untouched file is reported and left alone, an edited one is kept', async () => {
  const runtime = makeMemoryRuntime();
  await installAll(runtime);
  const after = runtime.writes;

  const again = await installAll(runtime);
  assert.equal(runtime.writes, after, 'a run over untouched files writes no byte, manifest included');
  assert.deepEqual(again.result.assets.map((entry) => entry.action), ['already', 'already', 'already', 'already', 'already']);

  // A person edits the skill: its bytes no longer match the record, so the file is theirs.
  runtime.files.set(SKILL, 'my own skill\n');
  const edited = await installAll(runtime);
  const skill = asset(edited.result, 'opencode', 'skill');
  assert.equal(skill.action, 'skipped');
  assert.match(skill.detail, /edited after it was installed/);
  assert.equal(runtime.files.get(SKILL), 'my own skill\n', 'the edited file is not overwritten');
  assert.equal(manifestOf(runtime).files[key(SKILL)].sha256, sha(shipped('skills/codetriage/SKILL.md')), 'and its record is not rewritten');
});

test('a file with no record is treated as a person file, never overwritten', async () => {
  // The shape of the bug: an older version wrote the skill, kept no record, and the file differs.
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, 'an old skill\n']]) });
  const { result, stdout } = await installAll(runtime);

  const skill = asset(result, 'opencode', 'skill');
  assert.equal(skill.action, 'skipped');
  assert.match(skill.detail, /no earlier version recorded writing it/);
  assert.equal(runtime.files.get(SKILL), 'an old skill\n', 'nothing was written over it');
  assert.match(stdout.text, /left alone/);

  // The files this run did create are recorded, so the next version reaches them.
  const { files } = manifestOf(runtime);
  assert.equal(files[key(COMMAND)].sha256, sha(shipped('commands/codetriage.md')));
  assert.equal(files[key(SKILL)], undefined, 'the unrecorded file stays unrecorded');
});

test('a file with no record that already holds our bytes is reported and its record is healed', async () => {
  // An older version wrote this file and kept no record: the bytes are ours, so nothing is written,
  // but the row is created so the next version can update it.
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, shipped('skills/codetriage/SKILL.md')]]) });
  const { result } = await installAll(runtime);

  assert.equal(asset(result, 'opencode', 'skill').action, 'already');
  assert.equal(manifestOf(runtime).files[key(SKILL)].sha256, sha(shipped('skills/codetriage/SKILL.md')));
});

test('a corrupt manifest is ignored, and the run rewrites it as valid JSON', async () => {
  const runtime = makeMemoryRuntime({ files: new Map([[MANIFEST, 'not json at all'], [SKILL, 'edited\n']]) });
  const { result } = await installAll(runtime);

  assert.equal(asset(result, 'opencode', 'skill').action, 'skipped', 'with no readable record every existing file is a person file');
  assert.equal(runtime.files.get(SKILL), 'edited\n');
  assert.equal(asset(result, 'claude', 'skill').action, 'installed', 'the rest of the run is unaffected');
  assert.equal(manifestOf(runtime).files[key(CLAUDE_SKILL)].version, VERSION);
});

test('a manifest that cannot be read does not fail the run', async () => {
  const runtime = makeMemoryRuntime({ files: new Map([[MANIFEST, '{"files":{}}']]) });
  const readText = runtime.readText;
  runtime.readText = (target) => {
    if (norm(target) === MANIFEST) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return readText(target);
  };

  const { result } = await installAll(runtime);
  assert.equal(result.assets.filter((entry) => entry.action === 'installed').length, 5, 'every file is created anyway');
  assert.equal(runtime.files.get(SKILL), shipped('skills/codetriage/SKILL.md'));
  assert.ok(manifestOf(runtime).files[key(SKILL)], 'and the record is rebuilt');
});

test('an unwritable cache costs the record, not the run', async () => {
  const runtime = makeMemoryRuntime();
  const writeText = runtime.writeText;
  const cacheWrite = (target) => norm(target).startsWith(CACHE);
  runtime.writeText = (target, text) => {
    if (cacheWrite(target)) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeText(target, text);
  };

  const { result } = await installAll(runtime);
  assert.equal(result.assets.filter((entry) => entry.action === 'installed').length, 5);
  assert.ok(!runtime.files.has(MANIFEST), 'the manifest was simply not written');
});

// The five runs below are the failure this fix is about: a file written by one version, no row for
// it, and a different version next time. Each one asserts the bytes on disk and the manifest row,
// because an action word alone would pass over a file that was written but never recorded.

const SKILL_TEXT = shipped('skills/codetriage/SKILL.md');
const COMMAND_TEXT = shipped('commands/codetriage.md');
const rowFor = (text, version = VERSION) => ({ sha256: sha(text), version });
const manifestWith = (rows) => JSON.stringify({ files: rows });

test('a file from the previous version is replaced and its new row is saved', async () => {
  const v1 = 'the skill as version one shipped it\n';
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, v1], [MANIFEST, manifestWith({ [key(SKILL)]: rowFor(v1, '0.0.1') })]]) });

  const { result } = await installAll(runtime);
  const skill = asset(result, 'opencode', 'skill');
  assert.equal(skill.action, 'updated');
  assert.equal(runtime.files.get(SKILL), SKILL_TEXT, 'the untouched v1 file holds the new text');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], rowFor(SKILL_TEXT), 'and the row describes the new text');
});

test('a row that is missing or stale is healed when the file already holds our bytes', async () => {
  const stale = { [key(SKILL)]: rowFor('a hash nothing on disk has\n', '0.0.1') };
  for (const rows of [undefined, stale]) {
    const files = new Map([[SKILL, SKILL_TEXT]]);
    if (rows) files.set(MANIFEST, manifestWith(rows));
    const runtime = makeMemoryRuntime({ files });

    const { result } = await installAll(runtime);
    assert.equal(asset(result, 'opencode', 'skill').action, 'already');
    assert.equal(runtime.files.get(SKILL), SKILL_TEXT, 'nothing is rewritten');
    assert.deepEqual(manifestOf(runtime).files[key(SKILL)], rowFor(SKILL_TEXT), 'the row is rewritten to the bytes on disk');
  }
});

test('a wrong row leaves that file alone and does not stop the good one updating in the same run', async () => {
  const v1command = 'the command as version one shipped it\n';
  const runtime = makeMemoryRuntime({
    files: new Map([
      [SKILL, 'a skill I wrote myself\n'],
      [COMMAND, v1command],
      [MANIFEST, manifestWith({ [key(SKILL)]: rowFor('a hash nothing on disk has\n', '0.0.1'), [key(COMMAND)]: rowFor(v1command, '0.0.1') })],
    ]),
  });

  const { result } = await installAll(runtime);
  const skill = asset(result, 'opencode', 'skill');
  assert.equal(skill.action, 'skipped');
  assert.match(skill.detail, /edited after it was installed/);
  assert.equal(runtime.files.get(SKILL), 'a skill I wrote myself\n', 'the mismatched file is not overwritten');
  assert.equal(manifestOf(runtime).files[key(SKILL)].sha256, sha('a hash nothing on disk has\n'), 'and its row is not touched');

  assert.equal(asset(result, 'opencode', 'command').action, 'updated');
  assert.equal(runtime.files.get(COMMAND), COMMAND_TEXT, 'the good file still updates');
  assert.deepEqual(manifestOf(runtime).files[key(COMMAND)], rowFor(COMMAND_TEXT), 'and its row is saved');
});

test('a write whose row was lost is healed, not reported as an edit', async () => {
  // The file holds exactly what this version ships and the manifest has no row: same version, so the
  // bytes prove the file is ours and the row is written back without a word about editing.
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, SKILL_TEXT]]) });

  const { result, stdout } = await installAll(runtime);
  assert.equal(asset(result, 'opencode', 'skill').action, 'already');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], rowFor(SKILL_TEXT), 'the lost row is written');
  assert.doesNotMatch(stdout.text, /differs|edited/);
  assert.equal(runtime.files.get(SKILL), SKILL_TEXT);
});

test('an unwritable cache reports the loss, and the next run heals the file it wrote', async () => {
  const runtime = makeMemoryRuntime();
  const writeText = runtime.writeText;
  runtime.writeText = (target, text) => {
    if (norm(target).startsWith(CACHE)) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeText(target, text);
  };

  const first = await installAll(runtime);
  const skill = asset(first.result, 'opencode', 'skill');
  assert.equal(skill.action, 'installed', 'the file is written and the run succeeds');
  assert.equal(first.result.skipped, false);
  assert.equal(runtime.files.get(SKILL), SKILL_TEXT);
  assert.ok(!runtime.files.has(MANIFEST));
  assert.ok(first.stdout.text.includes(`opencode — skill codetriage installed: ${skill.detail}`), 'the file is reported as installed');
  assert.match(first.stderr.text, /could not record the installed files in .*installed-files\.json/, 'and the lost record is reported');

  // The cache works again: with no row and our own bytes the file is not overwritten, it is recorded.
  runtime.writeText = writeText;
  const second = await installAll(runtime);
  assert.equal(asset(second.result, 'opencode', 'skill').action, 'already');
  assert.equal(runtime.files.get(SKILL), SKILL_TEXT, 'the file is left exactly as it was');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], rowFor(SKILL_TEXT), 'and the missing row is written');
  assert.doesNotMatch(second.stdout.text, /differs|edited/);
});

test('each row is saved with its own file, so a later save failure keeps the rows already earned', async () => {
  const runtime = makeMemoryRuntime();
  const writeText = runtime.writeText;
  let saves = 0;
  runtime.writeText = (target, text) => {
    if (norm(target) === MANIFEST && (saves += 1) > 1) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    writeText(target, text);
  };

  const { result, stderr } = await installAll(runtime);
  assert.equal(result.assets.filter((entry) => entry.action === 'installed').length, 5, 'every file is still written');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], rowFor(SKILL_TEXT), 'the first file row survived the later failures');
  assert.equal(manifestOf(runtime).files[key(COMMAND)], undefined, 'the rows after the first save are the ones lost');
  assert.match(stderr.text, /could not record the installed files/);
});

// `--adopt-assets` is the repair for the case above: a file an older version wrote, with no row.
// Adoption records the bytes found on disk instead of writing anything, so the next plain run can
// treat the file as ours.

test('--adopt-assets records an unrecorded file without writing it, and the next plain run updates it', async () => {
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, 'an old skill\n']]) });

  const adopted = await installAll(runtime, { adoptAssets: true });
  const skill = asset(adopted.result, 'opencode', 'skill');
  assert.equal(skill.action, 'adopted');
  assert.equal(runtime.files.get(SKILL), 'an old skill\n', 'not a byte of the adopted file was written');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], { sha256: sha('an old skill\n'), version: `${VERSION} (adopted)` });
  assert.equal(asset(adopted.result, 'claude', 'skill').action, 'installed', 'the files with no history are installed as usual');

  const next = await installAll(runtime);
  assert.equal(asset(next.result, 'opencode', 'skill').action, 'updated');
  assert.equal(runtime.files.get(SKILL), SKILL_TEXT, 'the adopted file updates on the next plain setup');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], rowFor(SKILL_TEXT));
});

test('--adopt-assets leaves a file that already has a record exactly as it was', async () => {
  const v1 = 'the skill as version one shipped it\n';
  const recorded = rowFor(v1, '0.1.6');
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, v1], [MANIFEST, manifestWith({ [key(SKILL)]: recorded })]]) });

  const { result } = await installAll(runtime, { adoptAssets: true });
  assert.equal(asset(result, 'opencode', 'skill').action, 'already');
  assert.equal(runtime.files.get(SKILL), v1, 'the recorded file is not touched');
  assert.deepEqual(manifestOf(runtime).files[key(SKILL)], recorded, 'and its row is unchanged');
});

test('a plain run names the exact adopt command once per unrecorded file', async () => {
  const runtime = makeMemoryRuntime({ files: new Map([[SKILL, 'an old skill\n']]) });

  const { stdout } = await installAll(runtime);
  assert.match(stdout.text, /no earlier version recorded writing it/, 'the reason is still the missing record');
  assert.match(stdout.text, /run `codetriage setup --adopt-assets` once/);
  assert.match(stdout.text, /if you installed an earlier version and never edited these files/);
  assert.equal(stdout.text.split('--adopt-assets').length - 1, 1, 'the hint appears once for one unrecorded file');
});

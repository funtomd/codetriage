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
  const result = await installIntegrations({ runtime, env: {}, stdout, stderr: sink(), home: HOME, ...options });
  return { result, stdout };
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
  assert.deepEqual(Object.keys(files).sort(), [COMMAND, CLAUDE_SKILL, CODEX_SKILL, SKILL].map(key).sort());
  for (const file of [SKILL, COMMAND, CLAUDE_SKILL, CODEX_SKILL]) {
    assert.deepEqual(files[key(file)], { sha256: sha(shipped(file === COMMAND ? 'commands/codetriage.md' : 'skills/codetriage/SKILL.md')), version: VERSION });
  }
});

test('an untouched file is reported and left alone, an edited one is kept', async () => {
  const runtime = makeMemoryRuntime();
  await installAll(runtime);
  const after = runtime.writes;

  const again = await installAll(runtime);
  assert.equal(runtime.writes, after, 'a run over untouched files writes no byte, manifest included');
  assert.deepEqual(again.result.assets.map((entry) => entry.action), ['already', 'already', 'already', 'already']);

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
  assert.equal(result.assets.filter((entry) => entry.action === 'installed').length, 4, 'every file is created anyway');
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
  assert.equal(result.assets.filter((entry) => entry.action === 'installed').length, 4);
  assert.ok(!runtime.files.has(MANIFEST), 'the manifest was simply not written');
});

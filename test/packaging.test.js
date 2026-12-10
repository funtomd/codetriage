// The manifest: the analyzers are real dependencies now (not peers/devDeps), the
// postinstall script ships, and the README dependency table carries links but no
// install command for the user.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

test('the analyzers are real dependencies, not devDependencies or peers', () => {
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}).sort(), ['@vue/compiler-sfc', 'dependency-cruiser', 'jscpd', 'typescript']);
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.peerDependencies, undefined);
});

test('the manifest declares the package name, bin, library export, engine floor, test and postinstall scripts', () => {
  assert.equal(manifest.name, '@funtomd/codetriage', 'the published name, scoped to the owner organization');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/, 'a release carries a real semantic version');
assert.notEqual(manifest.version, '0.0.0', 'never the placeholder version');
  assert.equal(manifest.engines.node, '^22.12.0 || ^24 || >=26', 'the floor dependency-cruiser 18 and its commander actually allow');
  assert.equal(manifest.bin.codetriage, 'bin/codetriage.js');
  assert.equal(manifest.exports['.'], './src/index.js');
  assert.ok(manifest.engines && manifest.engines.node, 'an engine floor is declared');
  assert.equal(manifest.scripts.test, 'node --test');
  assert.equal(manifest.scripts.postinstall, 'node scripts/postinstall.js');
});

test('the postinstall script is shipped in the package', () => {
  assert.ok(manifest.files.includes('scripts'), 'scripts/ is in files');
});

test('the skill and the opencode command ship with the package', () => {
  assert.ok(manifest.files.includes('assets'), 'assets/ is in files');
  const skill = readFileSync(path.join(root, 'assets/skills/codetriage/SKILL.md'), 'utf8');
  assert.match(skill, /^---\r?\nname: codetriage\r?\ndescription: /, 'the skill carries its frontmatter');
  assert.ok(skill.includes('report: "file"') && skill.includes('n: 10'), 'the skill says how to call the tool');

  const command = readFileSync(path.join(root, 'assets/commands/codetriage.md'), 'utf8');
  assert.match(command, /^---\r?\ndescription: /, 'the command carries a description');
  assert.ok(command.includes('$ARGUMENTS'), 'the command takes the argument string');
});

test('the README dependency table has upstream links and no install command', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  for (const url of ['github.com/sverweij/dependency-cruiser', 'github.com/kucherenko/jscpd', 'github.com/terryyin/lizard', 'www.python.org']) {
    assert.ok(readme.includes(url), `README links ${url}`);
  }
  assert.ok(readme.includes('npx @funtomd/codetriage'), 'the README shows the one runnable form of the scoped package');
  assert.ok(!/npx codetriage/.test(readme), 'and never an unscoped npx command');
  assert.ok(!/npm i -D/i.test(readme), 'no `npm i -D` command in the README');
  assert.ok(!/npm install dependency-cruiser/i.test(readme), 'no tool install command in the README');
  assert.ok(!/pip install/i.test(readme), 'no `pip install` command in the README');
});

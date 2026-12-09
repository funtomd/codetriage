// Requirement 10.2 and 10.3: the manifest declares no dependency and no
// development dependency, the two external analyzers are optional peers, and the
// suite runs on Node with nothing installed beyond Node itself.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

test('the manifest declares no runtime and no development dependency', () => {
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);
});

test('the two external analyzers are optional peer dependencies', () => {
  assert.ok(manifest.peerDependencies, 'peerDependencies is declared');
  assert.ok(manifest.peerDependencies['dependency-cruiser'], 'dependency-cruiser is a peer');
  assert.ok(manifest.peerDependencies.jscpd, 'jscpd is a peer');
  assert.equal(manifest.peerDependenciesMeta['dependency-cruiser'].optional, true);
  assert.equal(manifest.peerDependenciesMeta.jscpd.optional, true);
});

test('the manifest declares the bin entry, the library export and the engine floor', () => {
  assert.equal(manifest.bin.codetriage, 'bin/codetriage.js');
  assert.equal(manifest.exports['.'], './src/index.js');
  assert.ok(manifest.engines && manifest.engines.node, 'an engine floor is declared');
});

test('the test suite is node --test with nothing to install', () => {
  assert.equal(manifest.scripts.test, 'node --test');
  assert.equal(Object.keys(manifest.dependencies ?? {}).length, 0);
  assert.equal(Object.keys(manifest.devDependencies ?? {}).length, 0);
});

test('the README documents the external dependency table', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  for (const url of ['github.com/sverweij/dependency-cruiser', 'github.com/kucherenko/jscpd', 'github.com/terryyin/lizard', 'www.python.org']) {
    assert.ok(readme.includes(url), `README links ${url}`);
  }
});

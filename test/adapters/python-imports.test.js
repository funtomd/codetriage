// Requirement 7.1 (absolute, relative and source-layout resolution), 7.3 (an
// absent interpreter is unavailable with in_cycle null, not a failure) and 7.4
// (the scan writes no byte-code into the target). The relative and source-layout
// cases run the real interpreter over test/fixtures/py-pkg.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import analyzer from '../../src/adapters/python-imports/index.js';
import { createRuntime } from '../../src/core/runtime.js';

const root = fileURLToPath(new URL('../fixtures/py-pkg', import.meta.url));
const files = ['app.py', 'src/pkg/__init__.py', 'src/pkg/core.py', 'src/pkg/models.py', 'src/pkg/util.py'];

function context(ctxRoot, ctxFiles, runtime) {
  return { root: ctxRoot, files: ctxFiles, languages: new Map(), options: {}, inputs: {}, runtime };
}

function realContext() {
  return context(root, files, createRuntime());
}

test('it carries the Analyzer shape and supports Python only', () => {
  assert.equal(analyzer.id, 'own/python-imports');
  assert.deepEqual(analyzer.provides, []);
  assert.equal(analyzer.supports('python'), true);
  assert.equal(analyzer.supports('typescript'), false);
});

test('absolute, relative, two-level and source-layout imports resolve to files', async () => {
  const result = await analyzer.run(realContext());
  assert.equal(result.status, 'ok', `scan status ${result.status} ${JSON.stringify(result.warnings)}`);
  const has = (a, b) => result.edges.some(([from, to]) => from === a && to === b);

  assert.ok(has('app.py', 'src/pkg/core.py'), 'source layout: from src.pkg import core');
  assert.ok(has('src/pkg/__init__.py', 'src/pkg/util.py'), 'relative: from . import util');
  assert.ok(has('src/pkg/core.py', 'src/pkg/models.py'), 'relative: from . import models');
  assert.ok(has('src/pkg/core.py', 'src/pkg/util.py'), 'relative: from .util import helper');
  assert.ok(has('src/pkg/models.py', 'src/pkg/core.py'), 'chain in a cycle');
  assert.ok(has('src/pkg/models.py', 'src/pkg/util.py'), 'two-level relative: from ..pkg import util');

  // The standard library stays unresolved: every endpoint is a candidate file.
  const candidates = new Set(files);
  assert.ok(result.edges.every(([from, to]) => candidates.has(from) && candidates.has(to)), 'no stdlib edge');
});

test('the scan writes no byte-code cache into the target repository', async () => {
  const result = await analyzer.run(realContext());
  assert.equal(result.status, 'ok');
  assert.equal(existsSync(path.join(root, '__pycache__')), false, 'no __pycache__ at the root');
  assert.equal(existsSync(path.join(root, 'src', 'pkg', '__pycache__')), false, 'no __pycache__ in the package');
});

test('a file with a syntax error is skipped, not fatal', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ct-py-'));
  try {
    writeFileSync(path.join(dir, 'a.py'), 'import b\n');
    writeFileSync(path.join(dir, 'b.py'), 'value = 1\n');
    writeFileSync(path.join(dir, 'bad.py'), 'def (:\n');
    const result = await analyzer.run(context(dir, ['a.py', 'bad.py', 'b.py'], createRuntime()));
    assert.equal(result.status, 'ok');
    assert.deepEqual(result.edges, [['a.py', 'b.py']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an absent interpreter is unavailable, never a throw', async () => {
  const runtime = { execFile: () => ({ status: 1, stdout: '', stderr: 'ENOENT' }) };
  const result = await analyzer.run(context(root, files, runtime));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'interpreter-missing');
  assert.ok(result.warnings.some((w) => /interpreter/i.test(w)));
});

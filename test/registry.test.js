// Requirement 4.2 (a bad analyzer is a recorded status, exit 0), 4.3 (a timeout
// is a failed status with reason "timeout"), 5.3 (a conflict is E_REGISTRY_CONFLICT)
// and 5.4 (an unknown analyzer or field is E_CONFIG). The fixtures are three fake
// analyzers, a hand-written runtime and two broken configurations.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { AnalyzerContractError, assertAnalyzer } from '../src/core/analyzer.js';
import { readConfig, parseConfig, emptyConfig } from '../src/core/config.js';
import { createRegistry } from '../src/core/registry.js';
import { guard } from '../src/core/guard.js';
import { ConfigError, RegistryConflictError } from '../src/errors.js';
import { fakes, lines, dup, cycles } from './fixtures/fake-adapters.js';

const invalidConfig = readFileSync(new URL('./fixtures/config-invalid.json', import.meta.url), 'utf8');
const conflictConfig = readFileSync(new URL('./fixtures/config-conflict.json', import.meta.url), 'utf8');

function mapRuntime(files) {
  return {
    readText(target) {
      if (Object.prototype.hasOwnProperty.call(files, target)) return files[target];
      const error = new Error(`not found: ${target}`);
      error.code = 'ENOENT';
      throw error;
    },
  };
}

// --- the assertion ---------------------------------------------------------

test('the assertion refuses a malformed analyzer', () => {
  assert.throws(() => assertAnalyzer(null), AnalyzerContractError);
  assert.throws(() => assertAnalyzer({ id: '', provides: ['loc'] }), AnalyzerContractError);
  assert.throws(() => assertAnalyzer({ id: 'x', provides: 'loc' }), AnalyzerContractError);
  assert.throws(() => assertAnalyzer({ id: 'x', provides: ['nope'], supports() {}, run() {} }), AnalyzerContractError);
  assert.throws(() => assertAnalyzer({ id: 'x', provides: ['loc'], supports() {} }), AnalyzerContractError);
});

// --- configuration (5.4) ---------------------------------------------------

test('an unknown top-level key is E_CONFIG', () => {
  assert.throws(() => parseConfig(invalidConfig), (error) => error instanceof ConfigError && error.code === 'E_CONFIG');
});

test('an owner naming an unknown field is E_CONFIG', () => {
  assert.throws(
    () => parseConfig(JSON.stringify({ owner: { not_a_field: 'fake/lines' } })),
    (error) => error instanceof ConfigError,
  );
});

test('an absent configuration file reads as the empty default', () => {
  const runtime = mapRuntime({});
  assert.deepEqual(readConfig(runtime, 'codetriage.config.json'), emptyConfig());
});

// The analyzer options are numbers or nothing: a zero, a fraction, a string or an
// unknown key is E_CONFIG like any other bad key, so a typo never silently falls back to
// the analyzer's default.
test('an analyzer accepts positive-integer options and refuses anything else', () => {
  const config = parseConfig(JSON.stringify({ analyzers: { jscpd: { minTokens: 20, minLines: 3 } } }));
  assert.deepEqual(config.analyzers.jscpd, { minTokens: 20, minLines: 3 });

  for (const value of [0, -1, 1.5, '20', null]) {
    assert.throws(
      () => parseConfig(JSON.stringify({ analyzers: { jscpd: { minTokens: value } } })),
      (error) => error instanceof ConfigError && error.code === 'E_CONFIG',
      `${JSON.stringify(value)} is not a positive integer`,
    );
  }

  assert.throws(
    () => parseConfig(JSON.stringify({ analyzers: { jscpd: { threshold: 20 } } })),
    (error) => error instanceof ConfigError && /names an unknown key: threshold/.test(error.message),
  );
});

// --- the registry (5.3, 5.4, ordering) -------------------------------------

test('an unknown analyzer in the configuration is E_CONFIG', () => {
  const config = parseConfig(conflictConfig);
  assert.throws(
    () => createRegistry(fakes, config),
    (error) => error instanceof ConfigError && error.code === 'E_CONFIG',
  );
});

test('two analyzers claiming one field for one language is E_REGISTRY_CONFLICT', () => {
  const rival = {
    id: 'fake/rival',
    provides: ['loc'],
    supports: () => true,
    async run() {
      return { status: 'ok', reason: null, values: {} };
    },
  };
  assert.throws(
    () => createRegistry([...fakes, rival], {}),
    (error) => error instanceof RegistryConflictError && /loc/.test(error.message) && /fake\/lines/.test(error.message) && /fake\/rival/.test(error.message),
  );
});

test('an explicit owner resolves a deliberate overlap', () => {
  const rival = {
    id: 'fake/rival',
    provides: ['loc'],
    supports: () => true,
    async run() {
      return { status: 'ok', reason: null, values: {} };
    },
  };
  const config = parseConfig(JSON.stringify({ owner: { loc: 'fake/lines' } }));
  const registry = createRegistry([...fakes, rival], config);
  assert.equal(registry.ownerOf('loc', 'typescript'), 'fake/lines');
});

test('a graph consumer is ordered after the graph producers', () => {
  const registry = createRegistry([cycles, lines, dup], {});
  const ids = registry.ids();
  assert.equal(ids[ids.length - 1], 'fake/cycles', 'the consumer runs last');
  assert.ok(ids.indexOf('fake/lines') < ids.indexOf('fake/cycles'));
});

test('a disabled analyzer does not run and its field is unowned', () => {
  const config = parseConfig(JSON.stringify({ analyzers: { 'fake/dup': { enabled: false } } }));
  const registry = createRegistry(fakes, config);
  assert.ok(!registry.ids().includes('fake/dup'));
  assert.equal(registry.ownerOf('dup_lines', 'typescript'), null);
});

// --- the guard (4.2, 4.3) --------------------------------------------------

test('a throw becomes a failed status with reason "threw"', async () => {
  const analyzer = { id: 'x/throwing', provides: ['loc'], supports: () => true, run: async () => { throw new Error('boom'); } };
  const result = await guard(analyzer, {});
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'threw');
});

test('a non-zero exit becomes a failed status with reason "exit-nonzero"', async () => {
  const analyzer = {
    id: 'x/exit',
    provides: ['loc'],
    supports: () => true,
    run: async () => {
      throw Object.assign(new Error('exit 3'), { reason: 'exit-nonzero' });
    },
  };
  const result = await guard(analyzer, {});
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'exit-nonzero');
});

test('a malformed result becomes a failed status with reason "bad-output"', async () => {
  const analyzer = { id: 'x/bad', provides: ['loc'], supports: () => true, run: async () => ({ not: 'a result' }) };
  const result = await guard(analyzer, {});
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'bad-output');
});

test('a timeout becomes a failed status with reason "timeout"', async () => {
  const analyzer = {
    id: 'x/slow',
    provides: ['loc'],
    supports: () => true,
    run: () => new Promise((resolve) => setTimeout(() => resolve({ status: 'ok', reason: null }), 100)),
  };
  const result = await guard(analyzer, {}, { timeoutMs: 5 });
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'timeout');
});

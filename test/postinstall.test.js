// The postinstall probe is detection only: one line when something is missing, exit
// 0, never installs, never prompts. No test touches the network.

import test from 'node:test';
import assert from 'node:assert/strict';

import { missingLine, postinstall } from '../src/postinstall.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

test('no Python -> one line pointing at setup', () => {
  const line = missingLine(makeRuntime({ python: {} }), '.');
  assert.ok(line && /Python 3 not found/.test(line));
  assert.ok(/codetriage setup/.test(line));
});

test('Python but no lizard -> the lizard line', () => {
  const line = missingLine(makeRuntime({ python: { py: 0 }, lizard: false }), '.');
  assert.ok(line && /lizard not installed/.test(line));
  assert.ok(/codetriage setup/.test(line));
});

test('everything present -> no line', () => {
  assert.equal(missingLine(makeRuntime({ python: { py: 0 }, lizard: true }), '.'), null);
});

test('postinstall writes exactly one line, returns 0 and installs nothing', () => {
  const runtime = makeRuntime({ python: {} });
  let output = '';
  const code = postinstall(runtime, '.', { write(chunk) { output += chunk; return true; } });
  assert.equal(code, 0);
  assert.ok(output.trim().split('\n').length === 1, 'exactly one line');
  assert.ok(!runtime.calls.some((call) => call.includes('pip install')), 'never installs');
});

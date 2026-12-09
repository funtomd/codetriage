// Detection shared by the adapter, doctor, setup and postinstall.

import test from 'node:test';
import assert from 'node:assert/strict';

import { findPython, hasLizard } from '../src/tools.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

test('findPython returns the first interpreter that answers, in probe order', () => {
  const runtime = makeRuntime({ python: { python3: 9009, python: 9009, py: 0 } });
  const interpreter = findPython(runtime, '.');
  assert.equal(interpreter.file, 'py');
  assert.deepEqual(interpreter.prefix, ['-3']);
});

test('findPython is null when no interpreter answers', () => {
  assert.equal(findPython(makeRuntime({ python: {} }), '.'), null);
});

test('hasLizard reflects the lizard probe', () => {
  const present = findPython(makeRuntime({ python: { py: 0 } }), '.');
  assert.equal(hasLizard(makeRuntime({ python: { py: 0 }, lizard: true }), present, '.'), true);
  assert.equal(hasLizard(makeRuntime({ python: { py: 0 }, lizard: false }), present, '.'), false);
  assert.equal(hasLizard(null, null, '.'), false);
});

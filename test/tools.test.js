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

test('on a POSIX platform python3 is probed first, which is what macOS and Linux have', () => {
  const runtime = { ...makeRuntime({ python: { python3: 0, python: 0 } }), sep: '/', platform: 'linux' };
  const interpreter = findPython(runtime, '.');
  assert.equal(interpreter.file, 'python3');
  assert.equal(interpreter.prefix.length, 0);
  assert.ok(runtime.calls[0].startsWith('python3 '), `the first probe is python3, got ${runtime.calls[0]}`);
  assert.ok(runtime.calls.every((call) => !call.includes('where')), 'no Windows locator is run on POSIX');
});

test('hasLizard reflects the lizard probe', () => {
  const present = findPython(makeRuntime({ python: { py: 0 } }), '.');
  assert.equal(hasLizard(makeRuntime({ python: { py: 0 }, lizard: true }), present, '.'), true);
  assert.equal(hasLizard(makeRuntime({ python: { py: 0 }, lizard: false }), present, '.'), false);
  assert.equal(hasLizard(null, null, '.'), false);
});

test('a zero-byte launcher alias is skipped and the real interpreter path is used', () => {
  const alias = 'C:/Users/x/AppData/Local/Microsoft/WindowsApps/python3.exe';
  const real = 'C:/Users/x/AppData/Local/Python/bin/python3.exe';
  const runtime = makeRuntime({
    where: `${alias}\r\n${real}\r\n`,
    stat: (target) => ({ size: target === alias ? 0 : 1000, directory: false, file: true }),
    python: { [real]: 0 },
  });
  const interpreter = findPython(runtime, '.');
  assert.equal(interpreter.file, real, 'the stub is never launched and the real path is returned');
  assert.ok(!runtime.calls.some((call) => call.startsWith(alias)), 'the stub is not probed');
});

// `doctor` truth table: each external tool's presence and the install hint when it is
// missing. Read-only, exit 0.

import test from 'node:test';
import assert from 'node:assert/strict';

import { doctorRows, run as doctorRun } from '../src/commands/doctor.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

test('every external tool is reported missing with its install command', () => {
  const rows = doctorRows(makeRuntime({ python: {}, exists: () => false, where: false }), '.');
  assert.equal(rows.length, 4);
  for (const row of rows) {
    assert.equal(row.present, false, row.tool);
    assert.ok(row.install && row.install.length > 0, `${row.tool} install hint`);
  }
  const byTool = Object.fromEntries(rows.map((row) => [row.tool, row]));
  assert.match(byTool['Python 3'].install, /python\.org/);
  assert.match(byTool.lizard.install, /pip install --user lizard/);
});

test('present tools are reported present', () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, exists: (target) => /depcruise|jscpd/.test(target) });
  const rows = doctorRows(runtime, '.');
  assert.ok(rows.every((row) => row.present === true), JSON.stringify(rows));
});

test('doctor exits 0 and prints one line per tool', async () => {
  let output = '';
  const code = await doctorRun({ runtime: makeRuntime({ python: {} }), stdout: { write(chunk) { output += chunk; } } });
  assert.equal(code, 0);
  assert.equal(output.trim().split('\n').length, 4);
});

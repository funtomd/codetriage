// `doctor` truth table: resolved state and remediation per tool. Read-only, exit 0.

import test from 'node:test';
import assert from 'node:assert/strict';

import { doctorRows, run as doctorRun } from '../src/commands/doctor.js';
import { makeRuntime } from './fixtures/fake-runtime.js';

test('every tool is reported missing with a remediation', () => {
  const rows = doctorRows(makeRuntime({ python: {}, where: false }), '.');
  assert.equal(rows.length, 7, 'four analyzers and three coding agents');
  for (const row of rows) {
    assert.equal(row.present, false, row.tool);
    assert.ok(row.remediation && row.remediation.length > 0, `${row.tool} remediation`);
  }
  const byTool = Object.fromEntries(rows.map((row) => [row.tool, row]));
  assert.match(byTool['Python 3'].remediation, /prerequisite/);
  assert.match(byTool.lizard.remediation, /codetriage setup/);
  assert.match(byTool.opencode.remediation, /install opencode|CODETRIAGE_SKIP_AGENTS/);
});

test('resolved tools are reported present', () => {
  const runtime = makeRuntime({ python: { py: 0 }, lizard: true, where: true, agents: { opencode: 'ours', claude: 'ours', codex: 'ours' } });
  const rows = doctorRows(runtime, '.');
  assert.ok(rows.every((row) => row.present === true), JSON.stringify(rows));
});

test('doctor exits 0 and prints one line per tool', async () => {
  let output = '';
  const code = await doctorRun({ runtime: makeRuntime({ python: {}, where: false }), stdout: { write(chunk) { output += chunk; } } });
  assert.equal(code, 0);
  assert.equal(output.trim().split('\n').length, 7, 'one line per analyzer and per agent');
});

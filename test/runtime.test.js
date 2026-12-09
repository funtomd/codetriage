// The runtime port's child-process behaviour: a failing child's stderr must stay in the
// returned status, never on our own stderr. Measured defect (B3, then B5): execFileSync
// inherits stderr by default, so every failed probe (`where python3`, a Windows launcher
// alias) wrote its own message into the run's stderr — a Store prompt or a localized
// `where` error between our own warnings.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createRuntime } from '../src/core/runtime.js';

const RUNTIME_MODULE = fileURLToPath(new URL('../src/core/runtime.js', import.meta.url));

// Run a script in a child node process whose own stderr we capture, so an echoed
// grandchild message is visible as the outer process's stderr.
function runChild(script) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
}

test('a failing child keeps its stderr in the result and writes nothing to ours', () => {
  const script = `
    import { createRuntime } from ${JSON.stringify(new URL(`file://${RUNTIME_MODULE.replace(/\\/g, '/')}`).href)};
    const runtime = createRuntime();
    const result = runtime.execFile(process.execPath, ['-e', 'process.stderr.write("NOISE"); process.exit(3)']);
    process.stdout.write(JSON.stringify(result));
  `;
  const outer = runChild(script);
  const result = JSON.parse(outer.stdout);
  assert.equal(result.status, 3, 'the exit status is reported, not thrown');
  assert.match(result.stderr, /NOISE/, 'the child stderr is captured in the result');
  assert.equal(outer.stderr, '', 'and it does not reach our own stderr');
});

test('a child that does not exist is a status, not a throw and not a message', () => {
  const script = `
    import { createRuntime } from ${JSON.stringify(new URL(`file://${RUNTIME_MODULE.replace(/\\/g, '/')}`).href)};
    const runtime = createRuntime();
    const result = runtime.execFile('codetriage-no-such-binary', ['--version']);
    process.stdout.write(JSON.stringify({ status: result.status, stderr: result.stderr }));
  `;
  const outer = runChild(script);
  const result = JSON.parse(outer.stdout);
  assert.notEqual(result.status, 0);
  assert.equal(outer.stderr, '', 'no echoed error on our stderr');
});

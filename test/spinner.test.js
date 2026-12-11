// The preloader's one non-obvious requirement: it must keep painting while the main
// thread is blocked inside a synchronous analyzer binary. That is the whole reason it is
// a worker, and it cannot be asserted in-process (the test would have to block itself),
// so the check runs in a child whose stderr is captured.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const SPINNER = new URL('../src/spinner.js', import.meta.url).href;

const PROBE = `
  process.stderr.isTTY = true;
  const { startSpinner } = await import(${JSON.stringify(SPINNER)});
  const { execFileSync } = await import('node:child_process');
  const spinner = startSpinner();
  execFileSync(process.execPath, ['-e', 'const t = Date.now(); while (Date.now() - t < 2500) {}']);
  spinner.stage('dependency-cruiser');
  await spinner.stop();
  process.stderr.write('after\\n');
`;

test('the frames keep coming while the main thread is blocked, and the line is erased at stop', () => {
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', PROBE], { encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.stderr);
  const err = run.stderr ?? '';

  const frames = err.split('\r').filter((part) => /^[|/\\-] codetriage: \S/.test(part));
  assert.ok(frames.length >= 8, `the picture moves during the blocked call, saw ${frames.length} frames`);
  assert.match(err, /codetriage: starting/, 'the first label is the run itself');
  assert.match(err, /codetriage: dependency-cruiser/, 'a stage message relabels the line');
  // The worker needs a moment to boot, so the block is 2.5 s and the bar is 1.5 s: what is
  // asserted is that the clock advances during the call, not a frame count.
  const elapsed = [...err.matchAll(/(\d+\.\d)s/g)].map((match) => Number(match[1]));
  assert.ok(Math.max(...elapsed) >= 1.5, `the clock keeps moving while blocked, reached ${Math.max(...elapsed)}s`);
  assert.ok(new Set(frames.map((frame) => frame[0])).size > 1, 'the frames alternate');
  assert.match(err, /\r[ ]+\rafter\n$/, 'the line is erased before the next output, which starts at the margin');
});

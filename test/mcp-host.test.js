// A host test: the export report over a real repository, because the claim it makes ("every
// file row, in path byte order, exactly as metrics.ndjson writes it") is only worth something
// on a real slice. Skipped when the checkout is not there, so the suite stays portable.
//
// Set CODETRIAGE_HOST_REPO to point at another repository; the default is the pilot checkout
// used for the 0.1.0 measurements.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { slice } from '../src/index.js';
import { toNdjson } from '../src/core/serialise.js';
import { handleLine, rootFoldsCase, serve } from '../src/consumers/mcp.js';
import { createRuntime } from '../src/core/runtime.js';

const HOST_REPO = process.env.CODETRIAGE_HOST_REPO ?? 'E:/my-projects/kanji-flow';

let cached = null;
function hostSlice() {
  cached ??= slice(HOST_REPO, { timeoutMs: 180000 });
  return cached;
}

function exportPayload(assembled, args = { report: 'all' }) {
  const frame = handleLine(assembled, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: args } }));
  assert.equal(frame.result.isError, false, JSON.stringify(frame.error));
  return JSON.parse(frame.result.content[0].text);
}

test('report=all on a real repository returns the metrics.ndjson rows, and a prefix filters them', async (t) => {
  if (!existsSync(HOST_REPO)) {
    t.skip(`host repository not present: ${HOST_REPO}`);
    return;
  }

  const assembled = await hostSlice();
  const lines = toNdjson(assembled).trimEnd().split('\n');

  const payload = exportPayload(assembled);
  assert.equal(payload.report, 'all');
  assert.equal(payload.total, lines.length, 'one row per record of the same slice');
  assert.equal(payload.rows.length, lines.length);
  // the recorded measurement of the 0.1.0 pilot: 1439 records. A different checkout changes
  // this number, and that is the point of a host test: it is a measurement, not a constant.
  assert.equal(payload.total, 1439, `${HOST_REPO} no longer has 1439 records; update the recorded number`);
  assert.deepEqual(payload.rows[0], JSON.parse(lines[0]), 'the first row is the first metrics.ndjson line');
  assert.deepEqual(payload.rows.at(-1), JSON.parse(lines.at(-1)), 'and the last row is the last line');
  assert.ok(payload.rows.every((row) => !('score' in row)), 'no computed score in an export row');

  const sample = payload.rows.find((row) => row.path.includes('/'));
  const topSegment = sample.path.split('/')[0];
  const filtered = exportPayload(assembled, { report: 'all', path: topSegment });
  assert.ok(filtered.total > 0 && filtered.total < payload.total, `the prefix narrows the export (${filtered.total} of ${payload.total})`);
  assert.ok(filtered.rows.every((row) => row.path.startsWith(`${topSegment}/`)), 'every filtered row belongs to the prefix');
  assert.deepEqual(filtered.rows, payload.rows.filter((row) => row.path.startsWith(`${topSegment}/`)));
});

test('the export size recorded in the tool description matches the real payload', async (t) => {
  if (!existsSync(HOST_REPO)) {
    t.skip(`host repository not present: ${HOST_REPO}`);
    return;
  }
  const assembled = await hostSlice();
  const payload = exportPayload(assembled);
  const bytes = Buffer.byteLength(JSON.stringify(payload.rows), 'utf8');
  const kilobytes = Math.round(bytes / 1024);
  // The description states the measured sizes; this asserts they are the same order as reality,
  // so a stale sentence is caught rather than believed.
  const list = handleLine(assembled, JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
  const description = list.result.tools[0].description;
  assert.match(description, /KB/, 'the description states a size');
  assert.ok(payload.total >= 1000, `the real export has ${payload.total} rows`);
  assert.ok(kilobytes > 100, `the real export is ${kilobytes} KB`);
  assert.ok(description.includes(`${kilobytes}`) || description.includes(String(Math.round(kilobytes / 10) * 10)), `the description should name a size near ${kilobytes} KB`);
}).skip = false;

// The case probe on the machine this suite runs on: no fake runtime, a real file of the checkout.
// The probe flips the last letter of the first slice path, so the test performs exactly that check
// on the real filesystem and compares the two answers.
test('the case probe answers for the real filesystem it runs on', (t) => {
  const relative = 'package.json';
  const root = createRuntime().resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  if (!existsSync(root) || !existsSync(join(root, relative))) {
    t.skip(`this checkout is not at ${root}`);
    return;
  }
  const runtime = createRuntime();
  const flipped = join(root, `${relative.slice(0, -1)}N`);
  const onDisk = existsSync(flipped);
  const tiny = {
    schema: 'metrics/v1',
    root,
    files: [{ path: relative, language: 'javascript', loc: 1, rloc: 1, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: false, dup_lines: 0 }],
  };
  assert.equal(rootFoldsCase(tiny, runtime), onDisk, `the probe and existsSync must agree (flipped: ${flipped})`);

  // And the protocol follows the probe: a differently-cased path either answers the canonical path,
  // or keeps today's loud unknown, but never another file's record.
  const frame = handleLine(tiny, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: { report: 'file', path: 'PACKAGE.JSON' } } }), runtime);
  if (onDisk) {
    assert.equal(frame.result.isError, false, JSON.stringify(frame.error));
    assert.equal(JSON.parse(frame.result.content[0].text).path, relative, 'the payload carries the slice spelling');
  } else {
    assert.equal(frame.error.code, -32602);
    assert.match(frame.error.message, /unknown file: PACKAGE\.JSON/);
  }
}).skip = false;

// The five calls of the owner's bug report, over the real stdio frame path and a real repository:
// the acceptance is a measurement, so it is taken on the frame path a client actually uses.
test('the path forms answer over the real stdio frame path', async (t) => {
  if (!existsSync(HOST_REPO)) {
    t.skip(`host repository not present: ${HOST_REPO}`);
    return;
  }
  const assembled = await hostSlice();
  const calls = [
    { report: 'files' },
    { report: 'files', path: HOST_REPO },
    { report: 'files', path: 'app' },
    { report: 'files', path: `${HOST_REPO}/app` },
    { report: 'summary' },
    { report: 'summary', path: HOST_REPO },
    { report: 'summary', path: 'app' },
    { report: 'files', path: 'E:/definitely/not/the/root' },
  ];
  const input = new PassThrough();
  const output = new PassThrough();
  let collected = '';
  output.on('data', (chunk) => {
    collected += chunk.toString('utf8');
  });
  const done = serve(assembled, { input, output });
  calls.forEach((args, index) => {
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'codetriage', arguments: args } })}\n`);
  });
  input.end();
  await done;
  const frames = collected.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.equal(frames.length, calls.length, 'one answer per call, nothing else on the stream');
  const payloadOf = (index) => {
    assert.equal(frames[index].result.isError, false, JSON.stringify(frames[index].error));
    return JSON.parse(frames[index].result.content[0].text);
  };

  const [bare, absoluteRoot, relativeApp, absoluteApp, wholeSummary, absoluteSummary, appSummary, outside] = [0, 1, 2, 3, 4, 5, 6, 7];
  const all = payloadOf(bare);
  assert.equal(payloadOf(absoluteRoot).total, all.total, 'the absolute root path is the whole repository');
  assert.deepEqual(payloadOf(absoluteRoot).files.map((file) => file.path), all.files.map((file) => file.path));

  const app = payloadOf(relativeApp);
  assert.ok(app.total > 0 && app.total < all.total, `app/ is a subtree of the whole (${app.total} of ${all.total})`);
  assert.deepEqual(payloadOf(absoluteApp).files.map((file) => file.path), app.files.map((file) => file.path));

  const whole = payloadOf(wholeSummary);
  assert.equal(whole.scope, null);
  assert.equal(whole.files, all.total);
  assert.deepEqual(payloadOf(absoluteSummary), whole, 'summary with the root is summary with no path');
  const scoped = payloadOf(appSummary);
  assert.equal(scoped.scope, 'app');
  assert.ok(scoped.files > 0 && scoped.files < whole.files, `summary of app/ is smaller (${scoped.files} of ${whole.files})`);

  assert.equal(frames[outside].error.code, -32602);
  assert.ok(frames[outside].error.message.replace(/\\/g, '/').includes(assembled.root.replace(/\\/g, '/')), `the message names the root: ${frames[outside].error.message}`);

  // report=file with both spellings of one real path
  const vue = (assembled.files ?? []).find((file) => file.path.endsWith('DesktopSidebar.vue'));
  assert.ok(vue, 'the pilot repository holds a DesktopSidebar.vue');
  const fileCalls = [vue.path, `${assembled.root}/${vue.path}`.replace(/\\/g, '/')];
  const secondInput = new PassThrough();
  const secondOutput = new PassThrough();
  let secondCollected = '';
  secondOutput.on('data', (chunk) => {
    secondCollected += chunk.toString('utf8');
  });
  const second = serve(assembled, { input: secondInput, output: secondOutput });
  fileCalls.forEach((path, index) => {
    secondInput.write(`${JSON.stringify({ jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'codetriage', arguments: { report: 'file', path } } })}\n`);
  });
  secondInput.end();
  await second;
  const fileFrames = secondCollected.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.equal(fileFrames.length, 2);
  const byRelative = JSON.parse(fileFrames[0].result.content[0].text);
  const byAbsolute = JSON.parse(fileFrames[1].result.content[0].text);
  assert.equal(byAbsolute.path, vue.path);
  assert.deepEqual(byAbsolute.record, byRelative.record);
  assert.deepEqual(byAbsolute.rank, byRelative.rank);
}).skip = false;

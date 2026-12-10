// A host test: the export report over a real repository, because the claim it makes ("every
// file row, in path byte order, exactly as metrics.ndjson writes it") is only worth something
// on a real slice. Skipped when the checkout is not there, so the suite stays portable.
//
// Set CODETRIAGE_HOST_REPO to point at another repository; the default is the pilot checkout
// used for the 0.1.0 measurements.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { slice } from '../src/index.js';
import { toNdjson } from '../src/core/serialise.js';
import { handleLine } from '../src/consumers/mcp.js';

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

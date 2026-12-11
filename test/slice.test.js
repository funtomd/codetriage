// Requirement 1.1/1.3 (the command writes both artifacts and touches nothing else),
// 2.4 (a supported file carries loc and rloc with in_cycle and dup_lines null),
// 5.1 (a disabled analyzer nulls its fields), 5.2 (a configuration module adds an
// analyzer whose facts appear), 6.3 (the weights used are recorded), 7.2 (a Python
// cycle reaches the cycle list) and 10.1 (the library output equals the file).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { slice } from '../src/index.js';
import { toNdjson } from '../src/core/serialise.js';
import lines from '../src/adapters/lines/index.js';
import cycles from '../src/adapters/cycles/index.js';
import sliceCommand from '../src/commands/slice.js';

function project(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ct-slice-'));
  for (const [relative, content] of Object.entries(files)) {
    const absolute = path.join(dir, ...relative.split('/'));
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  return dir;
}

test('a supported file carries loc and rloc, with in_cycle and dup_lines null (2.4)', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n\nexport default a;\n' });
  const result = await slice(dir, { analyzers: [lines] });
  const record = result.files.find((file) => file.path === 'src/a.ts');
  assert.ok(record);
  assert.equal(result.schema, 'metrics/v1');
  assert.equal(record.loc, 3);
  assert.equal(record.rloc, 2);
  assert.equal(record.in_cycle, null);
  assert.equal(record.dup_lines, null);
});

test('the ranking weights used are recorded in the slice meta (6.3)', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const result = await slice(dir, {});
  assert.equal(result.meta.ranking.weights.rloc, 35);
  assert.equal(result.meta.ranking.metric, 'composite');
});

test('the library output equals metrics.ndjson the command writes, and the target is untouched (1.1, 1.3, 10.1)', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n', 'src/b.js': 'export const b = 2;\n' });
  const out = mkdtempSync(path.join(tmpdir(), 'ct-out-'));
  try {
    const before = readdirSync(dir, { recursive: true }).sort();
    const stderr = { write() {} };
    const stdout = { write() {} };
    const code = await sliceCommand({ path: dir, out, config: path.join(dir, 'codetriage.config.json'), stdout, stderr, allowDegraded: true, env: { CODETRIAGE_SKIP_SETUP: '1' } });

    assert.equal(code, 0);
    assert.ok(existsSync(path.join(out, 'metrics.ndjson')), 'the machine artifact is written');
    assert.ok(existsSync(path.join(out, 'triage.html')), 'the one human page is written');
    assert.ok(existsSync(path.join(out, 'report.md')), 'the ready-made tables are written');
    assert.ok(!existsSync(path.join(out, 'graph.html')), 'the page is one document, not two');

    const written = readFileSync(path.join(out, 'metrics.ndjson'), 'utf8');
    const library = await slice(dir, {});
    assert.equal(written, toNdjson(library), 'the file equals the library serialisation');

    const page = readFileSync(path.join(out, 'triage.html'), 'utf8');
    const block = page.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
    assert.ok(block, 'the human page embeds its data');
    const data = JSON.parse(block[1]);
    assert.equal(data.files.length, library.files.length, 'every file is a node');
    assert.equal(data.edges.length, library.edges.length, 'every edge is drawn');
    assert.ok(page.includes('<section id="files">'), 'and the tables are in the same document');

    const after = readdirSync(dir, { recursive: true }).sort();
    assert.deepEqual(after, before, 'the target repository gained no file');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('a configuration that disables an analyzer nulls its fields (5.1)', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const configPath = path.join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify({ analyzers: { 'own/lines': { enabled: false } } }));
  const result = await slice(dir, { config: configPath });
  const record = result.files.find((file) => file.path === 'src/a.ts');
  assert.equal(record.loc, null);
  assert.equal(record.rloc, null);
});

test('a configuration module adds an analyzer whose facts appear (5.2)', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  writeFileSync(
    path.join(dir, 'custom.mjs'),
    `export default {
  id: 'own/custom',
  provides: ['complexity'],
  supports: () => true,
  async run(context) {
    const values = {};
    for (const file of context.files) values[file] = { complexity: 7 };
    return { status: 'ok', reason: null, values };
  },
};
`,
  );
  const configPath = path.join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify({ analyzers: { 'own/custom': { module: './custom.mjs' } } }));
  const result = await slice(dir, { config: configPath, analyzers: [lines] });
  const record = result.files.find((file) => file.path === 'src/a.ts');
  assert.equal(record.complexity, 7);
});

// The thresholds travel from the configuration into the analyzer's context; the stand-in
// `jscpd` id keeps the registry from refusing a configuration key that names an analyzer
// this test does not run.
test('the jscpd thresholds reach the analyzers through the context', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  writeFileSync(
    path.join(dir, 'reader.mjs'),
    `export default {
  id: 'own/reader',
  provides: ['complexity'],
  supports: () => true,
  async run(context) {
    const values = {};
    const own = context.options.analyzers.jscpd ?? {};
    const seen = (own.minTokens ?? 0) * 100 + (own.minLines ?? 0);
    for (const file of context.files) values[file] = { complexity: seen };
    return { status: 'ok', reason: null, values };
  },
};
`,
  );
  const stand = { id: 'jscpd', provides: [], supports: () => false, async run() { return { status: 'ok', reason: null, values: {} }; } };
  const configPath = path.join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify({ analyzers: { jscpd: { minTokens: 20, minLines: 3 }, 'own/reader': { module: './reader.mjs' } } }));
  const result = await slice(dir, { config: configPath, analyzers: [lines, stand] });
  assert.equal(result.files.find((file) => file.path === 'src/a.ts').complexity, 2003, 'the reader saw minTokens 20 and minLines 3');
});

test('a Python cycle reaches the cycle list (7.2)', async () => {
  const pyRoot = fileURLToPath(new URL('./fixtures/py-pkg', import.meta.url));
  const result = await slice(pyRoot, {});
  const group = result.cycles.find((cycle) => cycle.members.includes('src/pkg/core.py') && cycle.members.includes('src/pkg/models.py'));
  assert.ok(group, 'core.py and models.py form one cycle');
  const core = result.files.find((file) => file.path === 'src/pkg/core.py');
  assert.equal(core.in_cycle, true);
});

test('a degraded graph producer marks the slice degraded and leaves in_cycle null', async () => {
  const dir = project({ 'src/a.ts': 'export const a = 1;\n' });
  const unavailable = {
    id: 'test/graph',
    provides: [],
    supports: () => true,
    async run() {
      return { status: 'unavailable', reason: 'binary-missing', edges: [], warnings: ['test/graph: the binary is missing'] };
    },
  };
  const result = await slice(dir, { analyzers: [lines, unavailable, cycles] });
  assert.equal(result.meta.graphDegraded, true);
  assert.deepEqual(result.meta.degradedGraphAnalyzers, ['test/graph']);
  const record = result.files.find((file) => file.path === 'src/a.ts');
  assert.equal(record.in_cycle, null);
});

test('a healthy graph producer does not mark the slice degraded', async () => {
  const dir = project({ 'src/a.ts': 'export const a = 1;\n', 'src/b.ts': 'export const b = 2;\n' });
  const healthy = {
    id: 'test/graph',
    provides: [],
    supports: () => true,
    async run() {
      return { status: 'ok', reason: null, edges: [['src/a.ts', 'src/b.ts']], warnings: [] };
    },
  };
  const result = await slice(dir, { analyzers: [lines, healthy, cycles] });
  assert.equal(result.meta.graphDegraded, false);
});

test('the slice command exits non-zero on a degraded graph unless --allow-degraded', async () => {
  const dir = project({ 'src/a.ts': 'export const a = 1;\n' });
  const out = mkdtempSync(path.join(tmpdir(), 'ct-out-'));
  const unavailable = {
    id: 'test/graph',
    provides: [],
    supports: () => true,
    async run() {
      return { status: 'unavailable', reason: 'binary-missing', edges: [], warnings: ['test/graph: missing'] };
    },
  };
  try {
    const analyzers = [lines, unavailable, cycles];
    const strict = await sliceCommand({ path: dir, out, config: path.join(dir, 'none.json'), analyzers, stderr: { write() {} }, env: { CODETRIAGE_SKIP_SETUP: '1' } });
    assert.equal(strict, 1, 'a degraded graph fails the run');
    const relaxed = await sliceCommand({ path: dir, out, config: path.join(dir, 'none.json'), analyzers, allowDegraded: true, stderr: { write() {} }, env: { CODETRIAGE_SKIP_SETUP: '1' } });
    assert.equal(relaxed, 0, '--allow-degraded accepts it');
    assert.ok(existsSync(path.join(out, 'metrics.ndjson')), 'artifacts are still written');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('the slice command drives the preloader with every stage and stops it before the summary', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const out = mkdtempSync(path.join(tmpdir(), 'ct-out-'));
  const stages = [];
  let stops = 0;
  try {
    const stderr = { text: '', write(chunk) { this.text += chunk; } };
    const code = await sliceCommand({
      path: dir,
      out,
      config: path.join(dir, 'none.json'),
      analyzers: [lines],
      stderr,
      env: { CODETRIAGE_SKIP_SETUP: '1' },
      spinner: () => ({ stage: (label) => stages.push(label), stop: async () => { stops += 1; } }),
    });
    assert.equal(code, 0);
    assert.deepEqual(stages, ['walking the tree', '1 files to analyze', 'own/lines', 'writing the artifacts']);
    assert.equal(stops, 1, 'the preloader is stopped exactly once');
    assert.match(stderr.text, /written to /, 'the summary is still printed');
    assert.doesNotMatch(stderr.text, /codetriage: /, 'and nothing else leaks into a run whose stderr is not the terminal');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('the slice command makes the install offer before it assembles (B5)', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const out = mkdtempSync(path.join(tmpdir(), 'ct-out-'));
  const contexts = [];
  try {
    const code = await sliceCommand({
      path: dir,
      out,
      config: path.join(dir, 'none.json'),
      analyzers: [lines],
      stderr: { write() {} },
      startInstall: async (context) => { contexts.push(context); return 0; },
      isTTY: true,
      platform: 'win32',
      env: {},
    });
    assert.equal(code, 0);
    assert.equal(contexts.length, 1, 'the offer ran once');
    assert.equal(contexts[0].root, dir, 'against the scanned repository');
    assert.equal(contexts[0].isTTY, true);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// The default keeps the repository root clean: with no --out, the artifacts go to
// ./.codetriage beside the invocation, and the summary names that directory.
test('a bare slice writes into ./.codetriage beside the invocation, not into the analysed root', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const cwd = mkdtempSync(path.join(tmpdir(), 'ct-cwd-'));
  try {
    const stderr = { text: '', write(chunk) { this.text += chunk; } };
    const code = await sliceCommand({ path: dir, cwd, config: path.join(dir, 'none.json'), analyzers: [lines], stderr, env: { CODETRIAGE_SKIP_SETUP: '1' } });
    assert.equal(code, 0);
    for (const artifact of ['metrics.ndjson', 'triage.html', 'report.md']) {
      assert.ok(existsSync(path.join(cwd, '.codetriage', artifact)), `${artifact} lands in ./.codetriage`);
    }
    assert.ok(!existsSync(path.join(dir, 'metrics.ndjson')), 'the analysed root gains no artifact');
    assert.match(stderr.text, /written to \.codetriage in \d+ ms/, 'the summary names the directory it wrote to');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('an explicit --out still wins over ./.codetriage', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const cwd = mkdtempSync(path.join(tmpdir(), 'ct-cwd-'));
  const out = mkdtempSync(path.join(tmpdir(), 'ct-out-'));
  try {
    const stderr = { text: '', write(chunk) { this.text += chunk; } };
    const code = await sliceCommand({ path: dir, cwd, out, config: path.join(dir, 'none.json'), analyzers: [lines], stderr, env: { CODETRIAGE_SKIP_SETUP: '1' } });
    assert.equal(code, 0);
    assert.ok(existsSync(path.join(out, 'metrics.ndjson')), 'the named directory is used');
    assert.ok(!existsSync(path.join(cwd, '.codetriage')), 'the default directory is not created beside it');
    assert.ok(stderr.text.includes(`written to ${out}`), 'the summary names the directory it used');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

// An agent runs slice itself, inside someone's repository: the artifacts directory ignores
// itself, so a fresh `.codetriage/` never appears in their `git status` and their own
// .gitignore is not edited. Written once, when absent, and counted in no summary.
test('the artifacts directory ignores itself, and a .gitignore already there is left alone', async () => {
  const dir = project({ 'src/a.ts': 'const a = 1;\n' });
  const cwd = mkdtempSync(path.join(tmpdir(), 'ct-cwd-'));
  const stderr = { text: '', write(chunk) { this.text += chunk; } };
  const run = (options) => sliceCommand({ path: dir, cwd, config: path.join(dir, 'none.json'), analyzers: [lines], stderr, env: { CODETRIAGE_SKIP_SETUP: '1' }, ...options });
  const out = mkdtempSync(path.join(tmpdir(), 'ct-out-'));
  try {
    assert.equal(await run({}), 0);
    const ignore = path.join(cwd, '.codetriage', '.gitignore');
    assert.equal(readFileSync(ignore, 'utf8'), '*\n', 'the directory ignores itself with the single line *');
    assert.ok(stderr.text.includes('1 files, 0 cycles, 0 clone pairs written to .codetriage'), `the summary counts the analysed files, not the ignored file: ${stderr.text}`);

    // A second run must not write it again: a timestamp from 2001 proves nothing touched it.
    const then = new Date('2001-02-03T04:05:06Z');
    utimesSync(ignore, then, then);
    assert.equal(await run({}), 0);
    assert.equal(statSync(ignore).mtimeMs, then.getTime(), 'a second run leaves the file untouched');

    // A person's own .gitignore is theirs: it is never replaced.
    writeFileSync(path.join(out, '.gitignore'), 'mine\n');
    assert.equal(await run({ out }), 0);
    assert.equal(readFileSync(path.join(out, '.gitignore'), 'utf8'), 'mine\n', 'an existing .gitignore is not overwritten');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

// Requirement 8: one MCP tool named `codetriage`, chosen by its required `report` argument
// (files, file, cycles, duplicates, summary), the four protocol methods and the notification,
// every argument validated, an error frame for a malformed line / unknown method / unknown
// tool / unknown report / missing path / unknown file, and survival of a bad frame. The
// server is driven over a pair of in-memory streams, i.e. the real frame path.

import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

import { handleLine, serve } from '../src/consumers/mcp.js';
import { toNdjson } from '../src/core/serialise.js';
import { enrichCycleGroup, detectCycleGroups, normaliseEdges } from '../src/core/graph.js';
import { sampleSlice } from './fixtures/slice-sample.js';

const REPORTS = ['files', 'file', 'deps', 'cycles', 'duplicates', 'summary', 'all', 'group', 'problems'];

function call(message) {
  return handleLine(sampleSlice, JSON.stringify(message));
}

function report(args, slice = sampleSlice, runtime = undefined) {
  return handleLine(slice, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: args } }), runtime);
}

function payloadOf(frame) {
  assert.equal(frame.result.isError, false);
  return JSON.parse(frame.result.content[0].text);
}

test('initialize answers the protocol version, tools capability and server info', () => {
  const frame = call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(frame.result.protocolVersion, '2025-06-18');
  assert.deepEqual(frame.result.capabilities, { tools: {} });
  assert.equal(frame.result.serverInfo.name, 'codetriage');
});

test('the initialized notification gets no answer', () => {
  assert.equal(call({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
});

test('tools/list returns exactly one tool named codetriage with the report argument', () => {
  const frame = call({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(frame.result.tools.length, 1);
  const [tool] = frame.result.tools;
  assert.equal(tool.name, 'codetriage');
  assert.ok(tool.description);
  assert.match(tool.description, /KB/, 'the description states the measured export size');
  assert.match(tool.description, /\ball\b/, 'and names the export report');
  assert.equal(tool.inputSchema.type, 'object');
  assert.deepEqual(tool.inputSchema.required, ['report']);
  assert.deepEqual(tool.inputSchema.properties.report.enum, REPORTS);
  assert.equal(tool.inputSchema.properties.n.minimum, 1);
  assert.equal(tool.inputSchema.properties.n.maximum, 1000);
});

test('report=files ranks with the requested metric and count, wrapped with its name', () => {
  const payload = payloadOf(report({ report: 'files', metric: 'score', n: 2 }));
  assert.equal(payload.report, 'files');
  assert.equal(payload.metric, 'score');
  assert.equal(payload.n, 2);
  assert.ok(payload.files.length <= 2);
  assert.ok(payload.weights);
  assert.equal(payload.total, 3);
  assert.ok(typeof payload.files[0].score === 'number');
});

test('report=cycles returns the groups with their edges, cuts and external importers', () => {
  const payload = payloadOf(report({ report: 'cycles' }));
  assert.equal(payload.report, 'cycles');
  assert.equal(payload.total, 1);
  const [group] = payload.groups;
  assert.deepEqual(group.members, ['src/a.ts', 'src/b.ts']);
  assert.equal(group.kind, 'module');
  assert.match(group.id, /^cycle-[0-9a-f]{12}$/, 'a stable id derived from the members');
  assert.deepEqual(group.edges, [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']], 'only edges whose both ends are in the group');
  assert.deepEqual(group.cuts, [
    { edge: ['src/a.ts', 'src/b.ts'], components: 2, largest: 1 },
    { edge: ['src/b.ts', 'src/a.ts'], components: 2, largest: 1 },
  ], 'each cut names the edge and the split it leaves');
  assert.deepEqual(group.externalImporters, { 'src/a.ts': 0, 'src/b.ts': 0 });
  assert.equal('note' in group, false, 'a group inside the cap carries no note');
});

test('report=cycles counts importers outside the group, never members', () => {
  // d.ts and e.ts pull a.ts; neither is in the cycle, so a barrel pulled by forty
  // modules can be told apart from the cycle it sits in.
  const slice = {
    ...sampleSlice,
    edges: [...sampleSlice.edges, ['src/d.ts', 'src/a.ts'], ['src/e.ts', 'src/a.ts'], ['src/a.ts', 'src/b.ts']],
  };
  const payload = payloadOf(report({ report: 'cycles' }, slice));
  assert.deepEqual(payload.groups[0].externalImporters, { 'src/a.ts': 2, 'src/b.ts': 0 });
});

test('report=cycles answers cuts null with a note for a group over the cap', () => {
  const big = groupOf31();
  const payload = payloadOf(report({ report: 'cycles' }, big));
  const [group] = payload.groups;
  assert.equal(group.members.length, 31);
  assert.equal(group.cuts, null);
  assert.match(group.note, /31 members exceeds the 30-member cap/);
});

// A ring of 31 files: one strongly connected component, past the cut cap.
function groupOf31() {
  const files = Array.from({ length: 31 }, (_, index) => `src/m${String(index).padStart(2, '0')}.ts`);
  const edges = files.map((file, index) => [file, files[(index + 1) % files.length]]);
  const rows = files.map((path) => ({ path, language: 'typescript', loc: 1, rloc: 1, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: true, dup_lines: 0 }));
  return enrichSlice({ files: rows, edges });
}

// A slice built by the same helpers the core uses, so its group carries the real
// id, edges and cuts rather than a hand-written approximation.
function enrichSlice({ files, edges }) {
  const sorted = normaliseEdges(edges);
  const { groups } = detectCycleGroups(sorted);
  return {
    ...sampleSlice,
    files,
    edges: sorted,
    cycles: groups.map((group) => enrichCycleGroup(group.kind, group.members, sorted)),
  };
}

test('report=duplicates returns the pairs with line ranges', () => {
  const payload = payloadOf(report({ report: 'duplicates' }));
  assert.equal(payload.report, 'duplicates');
  assert.equal(payload.total, 1);
  assert.deepEqual(payload.pairs[0].a, { path: 'src/a.ts', start: 1, end: 10 });
  assert.deepEqual(payload.pairs[0].b, { path: 'src/b.ts', start: 5, end: 14 });
});

test('report=file answers the record, score, rank, cycle and measured flags', () => {
  const payload = payloadOf(report({ report: 'file', path: 'src/a.ts' }));
  assert.equal(payload.report, 'file');
  assert.equal(payload.path, 'src/a.ts');
  assert.deepEqual(payload.record, {
    complexity: null,
    dup_lines: 10,
    in_cycle: true,
    language: 'typescript',
    loc: 100,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
    path: 'src/a.ts',
    rloc: 90,
    v: 1,
  });
  assert.ok(typeof payload.score === 'number' && payload.score > 0);
  assert.deepEqual(payload.rank, { position: 1, of: 3 });
  assert.deepEqual(payload.cycle, { kind: 'module', members: ['src/a.ts', 'src/b.ts'] });
  assert.deepEqual(payload.imports, ['src/b.ts'], 'what this file imports, from the slice edges');
  assert.equal(payload.importsTotal, 1);
  assert.deepEqual(payload.importedBy, ['src/b.ts'], 'what imports this file');
  assert.equal(payload.importedByTotal, 1);
  assert.equal(payload.scc.size, 2);
  assert.match(payload.scc.id, /^cycle-[0-9a-f]{12}$/);
  assert.deepEqual(payload.measured, {
    loc: true,
    rloc: true,
    dup_lines: true,
    in_cycle: true,
    complexity: false,
    logic_complexity: false,
    max_cx_per_fn: false,
    long_method: false,
  }, 'a null field is reported as unmeasured, so the agent never reads it as zero');
});

test('report=file on a file with no cycle answers cycle null, scc null and no edges', () => {
  const payload = payloadOf(report({ report: 'file', path: 'src/c.py' }));
  assert.equal(payload.cycle, null);
  assert.equal(payload.scc, null);
  assert.deepEqual(payload.imports, []);
  assert.deepEqual(payload.importedBy, []);
  assert.equal(payload.importsTotal, 0);
  assert.equal(payload.importedByTotal, 0);
  assert.equal(payload.record.in_cycle, null);
  assert.equal(payload.measured.in_cycle, false);
});

test('report=file keeps a migrations record null instead of zero', () => {
  const withMigration = {
    ...sampleSlice,
    files: [
      ...sampleSlice.files,
      { path: 'migrations/001.ts', language: 'typescript', loc: 20, rloc: 18, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: false, dup_lines: 0 },
    ],
  };
  const payload = payloadOf(report({ report: 'file', path: 'migrations/001.ts' }, withMigration));
  assert.equal(payload.record.complexity, null);
  assert.equal(payload.measured.complexity, false, 'unmeasured, not a measured zero');
  assert.equal(payload.measured.loc, true);
});

test('report=deps answers the neighbours, the scc summary and the whole group', () => {
  const payload = payloadOf(report({ report: 'deps', path: 'src/a.ts' }));
  assert.equal(payload.report, 'deps');
  assert.equal(payload.path, 'src/a.ts');
  assert.deepEqual(payload.imports, ['src/b.ts']);
  assert.deepEqual(payload.importedBy, ['src/b.ts']);
  assert.equal(payload.importsTotal, 1);
  assert.equal(payload.importedByTotal, 1);
  assert.equal(payload.scc.size, 2);
  const group = payload.cycle;
  assert.equal(group.id, payload.scc.id, 'the scc summary names the same group');
  assert.deepEqual(group.members, ['src/a.ts', 'src/b.ts']);
  assert.deepEqual(group.edges, [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/a.ts']]);
  assert.equal(group.cuts.length, 2);
  assert.equal(group.cuts[0].components, 2);
  assert.equal(group.cuts[0].largest, 1);
});

test('report=deps on a file outside any cycle answers cycle null', () => {
  const payload = payloadOf(report({ report: 'deps', path: 'src/c.py' }));
  assert.equal(payload.report, 'deps');
  assert.equal(payload.cycle, null);
  assert.equal(payload.scc, null);
});

test('report=deps needs a path and refuses the arguments it does not read', () => {
  const missing = report({ report: 'deps' });
  assert.equal(missing.error.code, -32602);
  assert.match(missing.error.message, /report=deps needs a path/);
  const metric = report({ report: 'deps', path: 'src/a.ts', metric: 'rloc' });
  assert.equal(metric.error.code, -32602);
  assert.match(metric.error.message, /metric applies to files and group/);
  const unknown = report({ report: 'deps', path: 'src/nope.ts' });
  assert.equal(unknown.error.code, -32602);
  assert.match(unknown.error.message, /unknown file: src\/nope\.ts/);
});

test('report=file and deps cap their neighbour lists but keep the totals', () => {
  const importers = Array.from({ length: 60 }, (_, index) => [`src/imp${String(index).padStart(2, '0')}.ts`, 'src/c.py']);
  const imports = Array.from({ length: 60 }, (_, index) => ['src/c.py', `src/out${String(index).padStart(2, '0')}.py`]);
  const slice = { ...sampleSlice, edges: [...sampleSlice.edges, ...importers, ...imports] };
  const deps = payloadOf(report({ report: 'deps', path: 'src/c.py' }, slice));
  assert.equal(deps.importedByTotal, 60);
  assert.equal(deps.importedBy.length, 50);
  assert.deepEqual(deps.importedBy, [...deps.importedBy].sort(), 'the capped list keeps path order');
  assert.equal(deps.importsTotal, 60);
  assert.equal(deps.imports.length, 50);
  const file = payloadOf(report({ report: 'file', path: 'src/c.py' }, slice));
  assert.equal(file.importedByTotal, 60);
  assert.equal(file.importedBy.length, 50);
  assert.equal(file.importsTotal, 60);
});

test('report=all returns every row as metrics.ndjson writes it, with no score', () => {
  const payload = payloadOf(report({ report: 'all' }));
  assert.equal(payload.report, 'all');
  assert.equal(payload.total, 3);
  assert.equal(payload.rows.length, 3);
  // the same bytes the NDJSON writer produces for the same slice
  const lines = toNdjson(sampleSlice).trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(payload.rows, lines);
  for (const row of payload.rows) {
    assert.equal(row.v, 1);
    assert.equal('score' in row, false, 'no computed score in an export row');
  }
});

test('report=all filters by a path prefix', () => {
  const payload = payloadOf(report({ report: 'all', path: 'src' }));
  assert.equal(payload.total, 3);
  const python = payloadOf(report({ report: 'all', path: 'src/c.py' }));
  assert.deepEqual(python.rows.map((row) => row.path), ['src/c.py'], 'a file path works as a prefix');
});
test('report=summary answers counts, sums, cycles, clones and the analyzer table', () => {
  const payload = payloadOf(report({ report: 'summary' }));
  assert.equal(payload.report, 'summary');
  assert.equal(payload.files, 3);
  assert.deepEqual(payload.by_language, { typescript: 2, python: 1 });
  assert.equal(payload.loc, 450);
  assert.equal(payload.rloc, 410);
  assert.equal(payload.cycles, 1);
  assert.equal(payload.clones, 1);
  assert.deepEqual(payload.analyzers, [
    { id: 'own/lines', status: 'ok', reason: null },
    { id: 'own/cycles', status: 'ok', reason: null },
  ]);
  assert.equal(payload.unmeasured_files.complexity, 3);
  assert.equal(payload.unmeasured_files.loc, undefined, 'a measured field is not listed');
});

test('an unknown report names the valid report values', () => {
  const frame = report({ report: 'nope' });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown report: nope/);
  for (const value of REPORTS) assert.ok(frame.error.message.includes(value), `names ${value}`);
  assert.equal(report({}).error.code, -32602, 'a missing report is invalid params too');
});

test('report=file without a path names the valid report values', () => {
  const frame = report({ report: 'file' });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /needs a path/);
  for (const value of REPORTS) assert.ok(frame.error.message.includes(value), `names ${value}`);
});

test('an unknown file path is a clear error with up to five closest paths', () => {
  const frame = report({ report: 'file', path: 'src/nope.ts' });
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown file: src\/nope\.ts/);
  assert.ok(Array.isArray(frame.error.data.closest));
  assert.ok(frame.error.data.closest.length <= 5 && frame.error.data.closest.length > 0);
  assert.ok(frame.error.data.closest.includes('src/a.ts'), 'the nearest paths are offered, not silence');
});

test('an argument the chosen report does not read is refused', () => {
  const metric = report({ report: 'file', path: 'src/a.ts', metric: 'rloc' });
  assert.equal(metric.error.code, -32602);
  assert.match(metric.error.message, /metric applies to files and group/);
  const pathOnCycles = report({ report: 'cycles', path: 'src' });
  assert.equal(pathOnCycles.error.code, -32602);
  assert.match(pathOnCycles.error.message, /path does not apply/);
});

test('ping answers an empty object', () => {
  const frame = call({ jsonrpc: '2.0', id: 6, method: 'ping' });
  assert.deepEqual(frame.result, {});
});

test('an unknown method is -32601', () => {
  const frame = call({ jsonrpc: '2.0', id: 7, method: 'does/not/exist' });
  assert.equal(frame.error.code, -32601);
});

test('an unknown tool is -32601', () => {
  const frame = call({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'worst_files', arguments: {} } });
  assert.equal(frame.error.code, -32601);
});

test('an out-of-range count is -32602', () => {
  const frame = report({ report: 'files', n: 5000 });
  assert.equal(frame.error.code, -32602);
});

test('a malformed line is -32700 and the next frame is still answered', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let collected = '';
  output.on('data', (chunk) => {
    collected += chunk.toString('utf8');
  });
  const done = serve(sampleSlice, { input, output });
  input.write('not json\n');
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping' })}\n`);
  input.end();
  await done;

  const frames = collected.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.equal(frames.length, 2, 'exactly two frames, nothing else on the stream');
  assert.equal(frames[0].error.code, -32700);
  assert.deepEqual(frames[1].result, {});
});

// --- one normaliser for every report that reads `path` -------------------------------------
// The owner reported three symptoms on a live session: an absolute Windows path matched nothing,
// `.` matched one file, and summary refused the argument outright. Every form below is a case of
// that report, so each one is pinned here rather than in a happy-path.
//
// The platform arrives through the injected runtime, so every form of every platform is pinned on
// one machine: the Windows spelling, the POSIX spelling, and a root reached through a symlink.

const WINDOWS = { sep: '\\', platform: 'win32', homedir: () => 'C:/Users/me', realpath: (target) => target };
const MACOS = {
  sep: '/',
  platform: 'darwin',
  homedir: () => '/Users/me',
  // /tmp is a symlink to /private/tmp on macOS
  realpath: (target) => String(target).replace(/^\/tmp(?=\/|$)/, '/private/tmp'),
};
const LINUX = { sep: '/', platform: 'linux', homedir: () => '/home/user', realpath: (target) => target };

const rooted = {
  ...sampleSlice,
  root: 'E:/repo',
  files: [
    ...sampleSlice.files,
    { path: 'app/DesktopSidebar.vue', language: 'vue', loc: 120, rloc: 100, complexity: 8, logic_complexity: 5, max_cx_per_fn: 3, long_method: 0, in_cycle: false, dup_lines: 4 },
    { path: 'app2/other.ts', language: 'typescript', loc: 10, rloc: 9, complexity: 1, logic_complexity: 1, max_cx_per_fn: 1, long_method: 0, in_cycle: false, dup_lines: 0 },
  ],
};

test('the root itself, an empty path and . all mean the whole repository', () => {
  const bare = payloadOf(report({ report: 'files', n: 100 }, rooted, WINDOWS));
  for (const path of ['E:/repo', 'e:\\repo\\', 'E:/repo/', '', '.', './']) {
    const payload = payloadOf(report({ report: 'files', n: 100, path }, rooted, WINDOWS));
    assert.equal(payload.total, bare.total, `path ${JSON.stringify(path)} is the whole repository`);
    assert.deepEqual(payload.files.map((file) => file.path), bare.files.map((file) => file.path));
  }
});

test('one subtree answers the same whichever way its prefix is spelled', () => {
  const expected = payloadOf(report({ report: 'files', n: 100, path: 'app' }, rooted, WINDOWS));
  assert.equal(expected.total, 1, 'app holds one file, and app2/ is a sibling that the prefix does not match');
  assert.equal(expected.files[0].path, 'app/DesktopSidebar.vue');
  for (const path of ['app/', './app', 'app', 'E:/repo/app', 'E:\\repo\\app\\']) {
    const payload = payloadOf(report({ report: 'files', n: 100, path }, rooted, WINDOWS));
    assert.equal(payload.total, 1, `path ${JSON.stringify(path)} is the same subtree`);
    assert.equal(payload.files[0].path, 'app/DesktopSidebar.vue');
  }
});

test('a POSIX absolute path, a ~ path and a path through a symlinked root reach the same prefix', () => {
  const posix = { ...rooted, root: '/home/user/repo' };
  const fromAbsolute = payloadOf(report({ report: 'summary', path: '/home/user/repo/src' }, posix, LINUX));
  assert.equal(fromAbsolute.scope, 'src');
  const fromRelative = payloadOf(report({ report: 'summary', path: 'src' }, posix, LINUX));
  assert.deepEqual(fromAbsolute, fromRelative, 'the absolute POSIX form is the relative form');
  assert.match(report({ report: 'summary', path: '/home/user/other' }, posix, LINUX).error.message, /outside the repository root/);

  // A home under /home/user: ~ expands through the runtime's homedir, not through a guess.
  const fromHome = payloadOf(report({ report: 'summary', path: '~/repo/src' }, posix, LINUX));
  assert.deepEqual(fromHome, fromRelative, '~ expands through the injected homedir');
  assert.match(report({ report: 'summary', path: '~/elsewhere' }, posix, LINUX).error.message, /outside the repository root/);

  // macOS /tmp: the slice holds the real root, the person types the symlinked one, and the other
  // way round. Both are the same subtree.
  const mac = { ...rooted, root: '/private/tmp/repo' };
  const throughSymlink = payloadOf(report({ report: 'summary', path: '/tmp/repo/src' }, mac, MACOS));
  assert.equal(throughSymlink.scope, 'src');
  assert.deepEqual(throughSymlink, payloadOf(report({ report: 'summary', path: 'src' }, mac, MACOS)));
  const symlinkedRoot = { ...rooted, root: '/tmp/repo' };
  const throughRealRoot = payloadOf(report({ report: 'summary', path: '/private/tmp/repo/src' }, symlinkedRoot, MACOS));
  assert.equal(throughRealRoot.scope, 'src');
  assert.deepEqual(throughRealRoot, payloadOf(report({ report: 'summary', path: 'src' }, symlinkedRoot, MACOS)));
});

test('a Windows drive path, a POSIX path and a symlinked root all resolve to one prefix', () => {
  const file = 'app/DesktopSidebar.vue';
  const withWindows = payloadOf(report({ report: 'file', path: `E:\\repo\\${file.replace(/\//g, '\\')}` }, rooted, WINDOWS));
  assert.equal(withWindows.path, file);
  const posix = { ...rooted, root: '/Users/me/repo' };
  const withPosix = payloadOf(report({ report: 'file', path: `/Users/me/repo/${file}` }, posix, MACOS));
  assert.equal(withPosix.path, file);
  assert.deepEqual(withPosix.record, withWindows.record, 'one file, two platforms, the same record');
  const mac = { ...rooted, root: '/private/tmp/repo' };
  const withSymlink = payloadOf(report({ report: 'file', path: `/tmp/repo/${file}` }, mac, MACOS));
  assert.equal(withSymlink.path, file, 'the record path is repository-relative POSIX, never the typed path');
});

test('no payload ever carries a backslash in a path', () => {
  for (const runtime of [WINDOWS, LINUX, MACOS]) {
    const slice = { ...rooted, root: runtime.platform === 'win32' ? 'E:/repo' : '/home/user/repo' };
    const all = payloadOf(report({ report: 'all' }, slice, runtime));
    assert.ok(all.rows.every((row) => !row.path.includes('\\')), `all rows stay POSIX on ${runtime.platform}`);
    const files = payloadOf(report({ report: 'files', n: 100 }, slice, runtime));
    assert.ok(files.files.every((row) => !row.path.includes('\\')), `ranked rows stay POSIX on ${runtime.platform}`);
    const one = payloadOf(report({ report: 'file', path: 'app/DesktopSidebar.vue' }, slice, runtime));
    assert.equal(one.path, 'app/DesktopSidebar.vue');
  }
});

test('a relative prefix is never resolved against the server working directory', () => {
  // The gate's scenario: a server running from /repo/packages/x, a root of /repo, and a relative
  // `src` that also exists under the working directory. realpath would hand back
  // /repo/packages/x/src, which starts with the root and would silently become packages/x/src.
  const cwdRuntime = { ...LINUX, realpath: (target) => (String(target) === 'src' ? '/repo/packages/x/src' : target) };
  const slice = { ...rooted, root: '/repo' };
  const payload = payloadOf(report({ report: 'summary', path: 'src' }, slice, cwdRuntime));
  assert.equal(payload.scope, 'src', 'the relative prefix stays what the client sent');
  const files = payloadOf(report({ report: 'files', n: 100, path: 'src' }, slice, cwdRuntime));
  assert.deepEqual(files.files.map((file) => file.path).sort(), ['src/a.ts', 'src/b.ts', 'src/c.py']);
});

test('a case-insensitive filesystem answers APP for app, and a case-sensitive one does not', () => {
  const APP = payloadOf(report({ report: 'summary', path: 'APP' }, rooted, WINDOWS));
  assert.equal(APP.scope, 'APP', 'the scope is what was asked for');
  assert.equal(APP.files, 1, 'NTFS folds, so app/DesktopSidebar.vue is found');
  const onMac = payloadOf(report({ report: 'summary', path: '/private/tmp/app' }, { ...rooted, root: '/private/tmp' }, MACOS));
  assert.equal(onMac.files, 1, 'APFS folds too');
  const onLinux = payloadOf(report({ report: 'summary', path: 'APP' }, { ...rooted, root: '/home/user/repo' }, LINUX));
  assert.equal(onLinux.files, 0, 'ext4 does not fold, so the same request is honestly empty');
});

test('report=file folds case only when the filesystem itself does, and answers the canonical path', () => {
  // A filesystem that answers the case-flipped twin and is the same file: NTFS, and macOS through
  // the slice check, both fold. The payload names the slice's own spelling either way. Each scenario
  // gets its own slice: the answer is cached on the slice object, as the server caches it per slice.
  const windowsFold = { ...WINDOWS, exists: () => true, realpath: (target) => String(target).toLowerCase() };
  assert.equal(payloadOf(report({ report: 'file', path: 'APP/DESKTOPSIDEBAR.VUE' }, { ...rooted }, windowsFold)).path, 'app/DesktopSidebar.vue');
  const macFold = { ...MACOS, exists: () => true };
  assert.equal(payloadOf(report({ report: 'file', path: '/private/tmp/APP/DesktopSidebar.vue' }, { ...rooted, root: '/private/tmp' }, macFold)).path, 'app/DesktopSidebar.vue');

  // A filesystem that does not hold the flipped twin keeps today's behaviour exactly: a clear
  // unknown with the closest paths, never a guess.
  const strict = { ...LINUX, exists: () => false };
  const frame = report({ report: 'file', path: 'APP/DESKTOPSIDEBAR.VUE' }, { ...rooted }, strict);
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown file: APP\/DESKTOPSIDEBAR\.VUE/);
  assert.ok(frame.error.data.closest.includes('app/DesktopSidebar.vue'), 'the closest list still offers the real spelling');
});

test('one case answer: a folding mount under linux folds in files, summary and file alike', () => {
  // WSL `/mnt/c` is the case that made the two halves disagree: the platform says linux, the
  // filesystem folds. Every report must read the filesystem's answer, not the platform's.
  const wsl = { sep: '/', platform: 'linux', homedir: () => '/home/user', realpath: (target) => String(target).toLowerCase(), exists: () => true };
  const slice = { ...rooted, root: '/mnt/c/repo' };
  const files = payloadOf(report({ report: 'files', n: 100, path: 'APP' }, slice, wsl));
  assert.equal(files.total, 1, 'files finds the subtree through the mount');
  assert.equal(files.files[0].path, 'app/DesktopSidebar.vue');
  const summary = payloadOf(report({ report: 'summary', path: 'APP' }, slice, wsl));
  assert.equal(summary.files, 1, 'summary counts the same subtree');
  assert.equal(summary.scope, 'APP');
  const one = payloadOf(report({ report: 'file', path: 'APP/DESKTOPSIDEBAR.VUE' }, slice, wsl));
  assert.equal(one.path, 'app/DesktopSidebar.vue', 'and file answers the same canonical path');
  const pairs = payloadOf(report({ report: 'duplicates', path: 'SRC' }, slice, wsl));
  assert.equal(pairs.total, 1, 'duplicates folds with the same answer');
});

test('one case answer: a case-sensitive mount under windows answers as ext4 would', () => {
  // A Windows platform whose filesystem is nonetheless case-sensitive: only the exact spelling of
  // the sampled file exists, so the flipped twin does not and nothing folds.
  const real = 'E:/repo/src/b.ts';
  const strict = {
    sep: '\\',
    platform: 'win32',
    homedir: () => 'C:/Users/me',
    realpath: (target) => target,
    exists: (target) => String(target) === real,
  };
  const slice = { ...rooted };
  assert.equal(payloadOf(report({ report: 'files', n: 100, path: 'APP' }, slice, strict)).total, 0);
  assert.equal(payloadOf(report({ report: 'summary', path: 'APP' }, slice, strict)).files, 0);
  const frame = report({ report: 'file', path: 'APP/DESKTOPSIDEBAR.VUE' }, slice, strict);
  assert.equal(frame.error.code, -32602);
  assert.match(frame.error.message, /unknown file/);
});

test('the case answer is asked of the filesystem once per slice', () => {
  let existsCalls = 0;
  const counting = {
    ...LINUX,
    exists: () => {
      existsCalls += 1;
      return false;
    },
  };
  const slice = { ...rooted, root: '/repo' };
  report({ report: 'files', n: 100, path: 'APP' }, slice, counting);
  report({ report: 'summary', path: 'APP' }, slice, counting);
  report({ report: 'duplicates', path: 'APP' }, slice, counting);
  report({ report: 'file', path: 'APP/x.ts' }, slice, counting);
  assert.equal(existsCalls, 1, 'a long-lived server probes once per slice');
  // A different slice is a different question, so it is asked once again.
  report({ report: 'file', path: 'APP/x.ts' }, { ...slice }, counting);
  assert.equal(existsCalls, 2);
});

test('a sample that vanished after the slice was built falls back to the platform, not to "flat"', () => {
  // The probe is lazy, so a checkout or a rename can remove the sampled file before the first call
  // that carries a path. A missing original makes the missing twin meaningless: the answer must be
  // the platform fallback, not a cached "does not fold" that would empty APP on NTFS for good.
  const gone = { sep: '\\', platform: 'win32', homedir: () => 'C:/Users/me', realpath: (target) => target, exists: () => false };
  const slice = { ...rooted };
  assert.equal(payloadOf(report({ report: 'files', n: 100, path: 'APP' }, slice, gone)).total, 1, 'win32 fallback still folds');
  assert.equal(payloadOf(report({ report: 'file', path: 'APP/DESKTOPSIDEBAR.VUE' }, slice, gone)).path, 'app/DesktopSidebar.vue');
});

test('a first file with no letter does not force the platform fallback', () => {
  const sampleable = {
    ...rooted,
    root: '/mnt/c/repo',
    files: [
      { path: '2024.10/1.2.ts', language: 'typescript', loc: 1, rloc: 1, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: false, dup_lines: 0 },
      { path: 'app/DesktopSidebar.vue', language: 'vue', loc: 120, rloc: 100, complexity: 8, logic_complexity: 5, max_cx_per_fn: 3, long_method: 0, in_cycle: false, dup_lines: 4 },
    ],
  };
  const wsl = { sep: '/', platform: 'linux', homedir: () => '/home/user', realpath: (target) => String(target).toLowerCase(), exists: () => true };
  assert.equal(payloadOf(report({ report: 'files', n: 100, path: 'APP' }, sampleable, wsl)).total, 1, 'the second file is the sample when the first has no letter');
});

test('a case-insensitive match that is not unique is reported as a defect, not resolved', () => {
  const twins = {
    ...rooted,
    files: [...rooted.files, { path: 'APP/DESKTOPSIDEBAR.VUE', language: 'vue', loc: 1, rloc: 1, complexity: 1, logic_complexity: 1, max_cx_per_fn: 1, long_method: 0, in_cycle: false, dup_lines: 0 }],
  };
  const folding = { ...WINDOWS, exists: () => true, realpath: (target) => String(target).toLowerCase() };
  const frame = report({ report: 'file', path: 'App/DesktopSidebar.vue' }, twins, folding);
  assert.equal(frame.error.code, -32603, 'two files that differ only by case cannot both exist on a folding filesystem');
  assert.match(frame.error.message, /ambiguous path: App\/DesktopSidebar\.vue matches 2 files/);
  assert.ok(frame.error.message.includes('app/DesktopSidebar.vue') && frame.error.message.includes('APP/DESKTOPSIDEBAR.VUE'));
  // An exact spelling still answers exactly, whatever else the slice holds.
  assert.equal(payloadOf(report({ report: 'file', path: 'APP/DESKTOPSIDEBAR.VUE' }, twins, folding)).path, 'APP/DESKTOPSIDEBAR.VUE');
});

test('a path that folds segments cannot pretend to be inside the repository', () => {
  const outside = report({ report: 'files', path: 'app/../../escape' }, rooted, WINDOWS);
  assert.equal(outside.error.code, -32602);
  assert.match(outside.error.message, /outside the repository root/);
  const inside = payloadOf(report({ report: 'files', n: 100, path: 'app/../src' }, rooted, WINDOWS));
  assert.equal(inside.total, 3, 'app/../src collapses to src');
});

test('report=all and report=duplicates apply the same normaliser to their prefix', () => {
  const all = payloadOf(report({ report: 'all', path: 'E:/repo/src' }, rooted, WINDOWS));
  assert.equal(all.total, 3);
  assert.ok(all.rows.every((row) => row.path.startsWith('src/')));
  const pairs = payloadOf(report({ report: 'duplicates', path: 'E:\\repo\\src\\' }, rooted, WINDOWS));
  assert.equal(pairs.total, 1);
  assert.deepEqual(pairs.pairs[0].a.path, 'src/a.ts');
});

test('report=file resolves an absolute or a root-prefixed path to the same record', () => {
  const relative = payloadOf(report({ report: 'file', path: 'app/DesktopSidebar.vue' }, rooted, WINDOWS));
  for (const path of ['E:/repo/app/DesktopSidebar.vue', 'E:\\repo\\app\\DesktopSidebar.vue', './app/DesktopSidebar.vue', 'app/DesktopSidebar.vue/']) {
    const payload = payloadOf(report({ report: 'file', path }, rooted, WINDOWS));
    assert.equal(payload.path, 'app/DesktopSidebar.vue', `path ${path} names the same file`);
    assert.deepEqual(payload.record, relative.record);
    assert.deepEqual(payload.rank, relative.rank);
  }
});

test('report=summary accepts a path and says which subtree it counted', () => {
  const whole = payloadOf(report({ report: 'summary' }, rooted, WINDOWS));
  assert.equal(whole.scope, null, 'no path is the whole repository');
  assert.equal(whole.files, 5);
  for (const path of ['E:/repo', 'E:\\repo\\', '.']) {
    const payload = payloadOf(report({ report: 'summary', path }, rooted, WINDOWS));
    assert.deepEqual(payload, whole, `summary with ${JSON.stringify(path)} is summary with no path`);
  }
  const app = payloadOf(report({ report: 'summary', path: 'app' }, rooted, WINDOWS));
  assert.equal(app.scope, 'app');
  assert.equal(app.files, 1);
  assert.ok(app.files < whole.files);
  assert.deepEqual(app.by_language, { vue: 1 });
  assert.equal(app.loc, 120);
  assert.equal(app.unmeasured_files.loc, undefined, 'the file under the prefix has a measured loc');
  assert.deepEqual(app.analyzers, whole.analyzers, 'the analyzer table is the slice, not the subtree');
  const absolute = payloadOf(report({ report: 'summary', path: 'E:/repo/app' }, rooted, WINDOWS));
  assert.deepEqual(absolute, app, 'an absolute subtree answers what the relative one answers');
});

test('a path outside the root is a usage error that names the root', () => {
  for (const path of ['E:/elsewhere/x', 'F:\\repo\\app', '/abs/path', '../outside']) {
    const frame = report({ report: 'files', path }, rooted, WINDOWS);
    assert.equal(frame.error.code, -32602, `path ${path} is refused`);
    assert.match(frame.error.message, /outside the repository root/);
    assert.ok(frame.error.message.includes('E:/repo'), `the message names the root: ${frame.error.message}`);
  }
});

test('cycles still refuses a path, and metric is still refused outside files and group', () => {
  assert.match(report({ report: 'cycles', path: 'src' }, rooted, WINDOWS).error.message, /path does not apply/);
  assert.match(report({ report: 'summary', metric: 'loc' }, rooted, WINDOWS).error.message, /metric applies to files and group/);
});

test('the tool description names the path forms, the scope field, deps and the edge totals', () => {
  const frame = call({ jsonrpc: '2.0', id: 9, method: 'tools/list' });
  const { description } = frame.result.tools[0];
  assert.match(description, /`path` narrows summary/);
  assert.match(description, /scope/);
  assert.match(description, /deps/);
  assert.match(description, /importedByTotal/, 'the description says deps and file carry the true importer total');
});

test('every report value answers over the stdio frame path', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let collected = '';
  output.on('data', (chunk) => {
    collected += chunk.toString('utf8');
  });
  const done = serve(sampleSlice, { input, output });
  const args = { files: { report: 'files', n: 3 }, file: { report: 'file', path: 'src/a.ts' }, deps: { report: 'deps', path: 'src/a.ts' }, cycles: { report: 'cycles' }, duplicates: { report: 'duplicates' }, summary: { report: 'summary' }, all: { report: 'all' }, group: { report: 'group', by: 'area' }, problems: { report: 'problems', kind: 'unmeasured' } };
  REPORTS.forEach((value, index) => {
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'codetriage', arguments: args[value] } })}\n`);
  });
  input.end();
  await done;

  const frames = collected.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.equal(frames.length, REPORTS.length, 'one frame per report, nothing else');
  for (const frame of frames) {
    assert.equal(frame.result.isError, false);
    const payload = JSON.parse(frame.result.content[0].text);
    assert.ok(REPORTS.includes(payload.report), `payload names its report: ${payload.report}`);
  }
});

// --- fresh: the reindex path ---------------------------------------------------------
//
// An agent edits files during a session; without `fresh` the server answers from the slice
// it built on the first call until the process dies. These tests drive the real frame path
// with a loader that stands in for the analysis, so a rebuild costs nothing.

const changedSlice = {
  ...sampleSlice,
  files: [
    ...sampleSlice.files,
    { path: 'src/d.ts', language: 'typescript', loc: 5, rloc: 5, complexity: null, logic_complexity: null, max_cx_per_fn: null, long_method: null, in_cycle: false, dup_lines: 0 },
  ],
};

async function session(loader, calls) {
  const input = new PassThrough();
  const output = new PassThrough();
  let collected = '';
  output.on('data', (chunk) => {
    collected += chunk.toString('utf8');
  });
  const done = serve(loader, { input, output });
  calls.forEach((args, index) => input.write(`${JSON.stringify({ jsonrpc: '2.0', id: index + 1, method: 'tools/call', params: { name: 'codetriage', arguments: args } })}\n`));
  input.end();
  await done;
  return collected.trimEnd().split('\n').map((line) => JSON.parse(line));
}

const payloadAt = (frames, at) => JSON.parse(frames[at].result.content[0].text);

test('the slice is built once, and fresh: true rebuilds it and says so', async () => {
  let assembled = 0;
  const loader = () => {
    assembled += 1;
    return assembled === 1 ? sampleSlice : changedSlice;
  };
  const frames = await session(loader, [{ report: 'summary' }, { report: 'summary' }, { report: 'summary', fresh: true }, { report: 'summary' }]);

  assert.equal(frames.length, 4, 'one answer per call, nothing else');
  assert.equal(assembled, 2, 'the analysis ran on the first call and once more for the fresh call');
  assert.equal(payloadAt(frames, 0).files, 3, 'the first call builds');
  assert.equal(payloadAt(frames, 1).files, 3, 'the second call is the memoized slice');
  assert.equal(payloadAt(frames, 1).fresh, undefined, 'a cached answer does not carry the key');
  assert.equal(payloadAt(frames, 2).files, 4, 'the fresh answer reflects the new rows');
  assert.equal(payloadAt(frames, 2).fresh, true, 'and says the numbers were recomputed');
  assert.equal(payloadAt(frames, 3).files, 4, 'the rebuilt slice is what later calls read');
  assert.equal(payloadAt(frames, 3).fresh, undefined);
  assert.equal(assembled, 2, 'and it is not built again for a cached call');
});

test('fresh does not bypass a report argument: the filters read the new slice', async () => {
  let assembled = 0;
  const loader = () => {
    assembled += 1;
    return assembled === 1 ? sampleSlice : changedSlice;
  };
  const frames = await session(loader, [
    { report: 'files', metric: 'dup_lines', min: 1, fresh: true },
    { report: 'files', in_cycle: false, fresh: true },
    { report: 'group', by: 'area', fresh: true },
  ]);
  const ranged = payloadAt(frames, 0);
  assert.equal(ranged.fresh, true);
  assert.deepEqual(ranged.files.map((file) => file.path), ['src/a.ts'], 'the range still keeps only measured rows');
  assert.equal(ranged.min, 1, 'the filter is still echoed');
  assert.deepEqual(payloadAt(frames, 1).files.map((file) => file.path).sort(), ['src/b.ts', 'src/d.ts'], 'in_cycle still reads the new rows');
  assert.equal(payloadAt(frames, 2).total, 1, 'group still folds the new slice');
  assert.equal(assembled, 3, 'every fresh call rebuilt');
});

test('a failed rebuild answers the analysis error and the old slice still answers', async () => {
  let assembled = 0;
  const loader = () => {
    assembled += 1;
    if (assembled === 2) throw new Error('the analyzer exploded');
    return sampleSlice;
  };
  const frames = await session(loader, [{ report: 'summary' }, { report: 'summary', fresh: true }, { report: 'summary' }]);

  assert.equal(frames[1].error.code, -32603, 'the failure is this call’s answer');
  assert.match(frames[1].error.message, /the analysis failed: the analyzer exploded/);
  assert.equal(frames[0].result.isError, false);
  const after = payloadAt(frames, 2);
  assert.equal(after.files, 3, 'the next call still answers from the slice built before the failure');
  assert.equal(after.fresh, undefined);
  assert.equal(assembled, 2, 'and it did not run the analysis again');
});

test('fresh must be a boolean, and the schema offers it on every report', () => {
  const refused = report({ report: 'summary', fresh: 'yes' });
  assert.equal(refused.error.code, -32602);
  assert.match(refused.error.message, /fresh must be true or false/);

  const [tool] = call({ jsonrpc: '2.0', id: 30, method: 'tools/list' }).result.tools;
  assert.equal(tool.inputSchema.properties.fresh.type, 'boolean', 'fresh is an argument, not a report');
  assert.match(tool.description, /fresh: true/, 'and the description names the reindex path');
});

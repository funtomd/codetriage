// The graph page: one self-contained document built from the slice. These tests
// hold the offline contract (no external reference, no script source), the data
// contract (the embedded JSON is the slice's own file and edge set), the four
// levels the page folds that set onto, the problem edge flag the cycle groups
// decide, and the two promises a reader relies on: the same slice renders
// byte-identical, and a value nobody measured reaches the page as null rather
// than a zero.

import test from 'node:test';
import assert from 'node:assert/strict';

import pkg from '../package.json' with { type: 'json' };

import { render } from '../src/consumers/graph-html.js';
import { handleLine } from '../src/consumers/mcp.js';
import { enrichCycleGroup } from '../src/core/graph.js';
import { sampleSlice } from './fixtures/slice-sample.js';
import { loadPage } from './fixtures/dom-shim.js';

function payloadOf(html) {
  const match = html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'the data block is present');
  return JSON.parse(match[1]);
}

// Two modules, one cycle inside `alpha`, one plain import across the boundary:
// enough to tell a problem edge from an ordinary one without a real repository.
const crossEdges = [
  ['src/modules/alpha/a.ts', 'src/modules/alpha/b.ts'],
  ['src/modules/alpha/b.ts', 'src/modules/alpha/a.ts'],
  ['src/modules/alpha/a.ts', 'src/core/util.ts'],
  ['src/core/util.ts', 'src/modules/beta/c.ts'],
];
const crossSlice = {
  schema: 'metrics/v1',
  files: ['src/modules/alpha/a.ts', 'src/modules/alpha/b.ts', 'src/core/util.ts', 'src/modules/beta/c.ts'].map((p) => ({
    path: p,
    language: 'typescript',
    loc: 10,
    rloc: 8,
    dup_lines: null,
    in_cycle: p === 'src/modules/alpha/a.ts' || p === 'src/modules/alpha/b.ts' ? true : false,
    complexity: null,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
  })),
  edges: crossEdges,
  cycles: [enrichCycleGroup('module', ['src/modules/alpha/a.ts', 'src/modules/alpha/b.ts'], crossEdges)],
  clones: [],
};

test('the page references nothing external and loads no script', () => {
  const html = render(sampleSlice);
  assert.ok(!/https?:\/\//i.test(html), 'no external url');
  assert.ok(!/\/\/cdn/i.test(html), 'no cdn');
  assert.ok(!/<link/i.test(html), 'no link element');
  assert.ok(!/<script[^>]*\bsrc=/i.test(html), 'no external script source');
  assert.ok(!/\bfetch\s*\(/.test(html), 'no fetch');
  assert.ok(!/\bimport\s*\(/.test(html), 'no dynamic import');
});

test('the page names the library version it was written by', () => {
  const html = render(sampleSlice);
  assert.ok(html.includes(`<span class="ver">${pkg.version}</span>`), 'the header carries the version');
});

test('the header carries the project mark', () => {
  const html = render(sampleSlice);
  assert.equal((html.match(/class="mark"/g) ?? []).length, 1, 'one mark in the header');
  assert.match(html, /<header>\s*<div class="brand"><svg class="mark" viewBox="0 0 100 100" aria-hidden="true"/, 'it opens the header with the title, decorative');
});

test('the six views are offered and cycles is still the default', () => {
  const html = render(sampleSlice);
  for (const level of ['areas', 'modules', 'modfiles', 'tangle', 'files', 'cycles']) {
    assert.ok(html.includes(`data-view="${level}"`), `${level} level`);
  }
  assert.match(html, /data-view="cycles" aria-selected="true"/, 'cycles opens first');
  assert.match(html, /data-view="areas" aria-selected="false"/, 'the others start unselected');
  assert.ok(html.includes('id="reportTab"'), 'the tables are one tab away');
});

test('the embedded JSON keeps the slice files, edges and groups', () => {
  const data = payloadOf(render(sampleSlice));
  assert.equal(data.fields.length, 10, 'ten fields per row');
  assert.deepEqual(data.fields.slice(0, 2), ['path', 'score']);
  assert.equal(data.files.length, sampleSlice.files.length);
  assert.equal(data.edges.length, sampleSlice.edges.length);
  assert.equal(data.groups.length, sampleSlice.cycles.length);
  assert.deepEqual(data.files.map((row) => row[0]).sort(), ['src/a.ts', 'src/b.ts', 'src/c.py'], 'rows are the slice files');
});

test('a cycle group carries its members, cuts and external importer counts', () => {
  const data = payloadOf(render(sampleSlice));
  const group = data.groups[0];
  assert.equal(group.members.length, 2);
  assert.ok(group.cuts.length >= 1, 'the group has cuts');
  for (const cut of group.cuts) {
    assert.equal(typeof cut.components, 'number');
    assert.equal(typeof cut.largest, 'number');
    assert.equal(cut.edge.length, 2);
  }
  assert.deepEqual(group.externalImporters.map((entry) => entry[1]), [0, 0], 'nothing outside imports this cycle');
});

test('the module and area levels are folded from the payload, not shipped twice', () => {
  const data = payloadOf(render(crossSlice));
  assert.deepEqual(data.areas, ['src/core', 'src/modules']);
  assert.deepEqual(data.modules, ['src/core', 'src/modules/alpha', 'src/modules/beta']);
  // One index per file row, so the page can fold the one edge list itself.
  assert.equal(data.fileArea.length, data.files.length);
  assert.equal(data.fileModule.length, data.files.length);
  const at = (path) => data.files.findIndex((row) => row[0] === path);
  assert.equal(data.modules[data.fileModule[at('src/modules/alpha/a.ts')]], 'src/modules/alpha');
  assert.equal(data.areas[data.fileArea[at('src/modules/alpha/a.ts')]], 'src/modules');
  assert.equal(data.areas[data.fileArea[at('src/core/util.ts')]], 'src/core');
});

// The page used to fold folders itself (its own dirOf/headOf), so a key it grouped by
// could drift from the one report=group answers. It now groups on the fold core/fold.js
// produced, and this reads the keys the module level actually draws.
const foldSlice = {
  schema: 'metrics/v1',
  files: ['src/core/a.ts', 'src/app/b.ts', 'src/app/deep/c.ts', 'lib/d.ts'].map((p) => ({
    path: p,
    language: 'typescript',
    loc: 10,
    rloc: 8,
    dup_lines: null,
    in_cycle: false,
    complexity: null,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
  })),
  edges: [['src/core/a.ts', 'src/app/b.ts']],
  cycles: [],
  clones: [],
};

// The folder keys the page drew, read off the nodes it appended.
function drawnKeys(page) {
  const keys = [];
  const walk = (node) => {
    if (node.attrs && node.attrs['data-key'] !== undefined) keys.push(node.attrs['data-key']);
    (node.childNodes || []).forEach(walk);
  };
  walk(page.document.getElementById('vp'));
  return keys.sort();
}

test('the module level groups a file under the key report=group answers', () => {
  const page = loadPage(render(foldSlice));
  page.clickTab('modules');

  const frame = handleLine(
    foldSlice,
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codetriage', arguments: { report: 'group', by: 'module' } } }),
  );
  const groupKeys = JSON.parse(frame.result.content[0].text).groups.map((group) => group.key).sort();

  assert.deepEqual(drawnKeys(page), ['lib', 'src/app', 'src/app/deep', 'src/core'], 'the page folds on three segments');
  assert.deepEqual(drawnKeys(page), groupKeys, 'the page and report=group name the same modules');
});

test('the module level keeps two same-named modules folders apart', () => {
  const slice = {
    schema: 'metrics/v1',
    files: ['src/modules/foo/d.ts', 'lib/modules/foo/e.ts'].map((path) => ({
      path,
      language: 'typescript',
      loc: 10,
      rloc: 8,
      dup_lines: null,
      in_cycle: false,
      complexity: null,
      logic_complexity: null,
      long_method: null,
      max_cx_per_fn: null,
    })),
    edges: [],
    cycles: [],
    clones: [],
  };
  const page = loadPage(render(slice));
  page.clickTab('modules');

  assert.deepEqual(drawnKeys(page), ['lib/modules/foo', 'src/modules/foo'], 'two nodes, keyed by the full path');
});

test('an edge that closes a cycle is flagged, an ordinary import is not', () => {
  const data = payloadOf(render(crossSlice));
  const flag = (from, to) => {
    const a = data.files.findIndex((row) => row[0] === from);
    const b = data.files.findIndex((row) => row[0] === to);
    const edge = data.edges.find((pair) => pair[0] === a && pair[1] === b);
    assert.ok(edge, `edge ${from} -> ${to} is in the payload`);
    return edge[2];
  };
  assert.equal(flag('src/modules/alpha/a.ts', 'src/modules/alpha/b.ts'), 1, 'a -> b closes the cycle');
  assert.equal(flag('src/modules/alpha/b.ts', 'src/modules/alpha/a.ts'), 1, 'b -> a closes it too');
  assert.equal(flag('src/modules/alpha/a.ts', 'src/core/util.ts'), 0, 'leaving the cycle is ordinary');
  assert.equal(flag('src/core/util.ts', 'src/modules/beta/c.ts'), 0, 'another ordinary import');
  assert.equal(data.edges.filter((edge) => edge[2] === 1).length, 2, 'exactly the two cycle edges are red');
});

test('focus narrows to depth 2 and announces its cap', () => {
  const html = render(sampleSlice);
  assert.match(html, /FOCUS_DEPTH = 2/, 'two steps out, both directions');
  assert.match(html, /FOCUS_NODES = 120/, 'node cap');
  assert.match(html, /FOCUS_EDGES = 400/, 'edge cap');
  assert.ok(html.includes("' neighbours shown'"), 'the panel says how much of the neighbourhood it shows');
  assert.ok(html.includes('id="back"'), 'a back control exists');
});

test('the tangle toggle exists and starts off', () => {
  const html = render(sampleSlice);
  assert.match(html, /id="onlyBad"[^>]*>only problematic</, 'the pilot\'s toggle is there');
  assert.ok(!/id="onlyBad"[^>]*class="[^"]*\bon\b/.test(html), 'not switched on in the markup');
  assert.match(html, /\bonlyBad = false\b/, 'the state starts off');
});

test('a value nobody measured arrives as null, never as zero', () => {
  const data = payloadOf(render(sampleSlice));
  const c = data.files.find((row) => row[0] === 'src/c.py');
  const at = (field) => c[data.fields.indexOf(field)];
  assert.equal(at('loc'), 50);
  assert.equal(at('dup_lines'), null);
  assert.equal(at('in_cycle'), null);
  assert.equal(at('max_cx_per_fn'), null);
});

test('two renders of one slice are byte-identical and carry no machine path', () => {
  const first = render(sampleSlice);
  const second = render(sampleSlice);
  assert.equal(first, second);
  assert.ok(!/[A-Za-z]:[\\/]/.test(first), 'no absolute drive path');
});

// The budget is about the page, not about the snapshot someone made of it: 3 000
// files and ~6 800 edges is the size of the repository this page is written for.
function syntheticSlice(fileCount, moduleCount) {
  const perModule = Math.ceil(fileCount / moduleCount);
  const files = [];
  for (let at = 0; at < fileCount; at += 1) {
    const module = String(Math.floor(at / perModule)).padStart(2, '0');
    const index = String(at % perModule).padStart(3, '0');
    files.push({
      path: `src/modules/module-${module}/file-${index}.ts`,
      language: 'typescript',
      loc: 40 + (at % 90),
      rloc: 35 + (at % 80),
      dup_lines: at % 3 === 0 ? 4 : 0,
      in_cycle: false,
      complexity: at % 40,
      logic_complexity: at % 70,
      long_method: at % 5,
      max_cx_per_fn: 2 + (at % 12),
    });
  }
  const paths = files.map((file) => file.path);
  const cycles = [];
  const cyclic = new Set();
  for (let at = 0; at + 3 < fileCount; at += 371) {
    const members = [paths[at], paths[at + 1], paths[at + 2], paths[at + 3]].sort();
    const internal = members.map((path, index) => [path, members[(index + 1) % members.length]]);
    for (const path of members) cyclic.add(path);
    cycles.push(enrichCycleGroup('module', members, internal));
  }
  for (const file of files) file.in_cycle = cyclic.has(file.path);

  const edges = [];
  for (let at = 0; at < fileCount; at += 1) {
    if (at > 0) edges.push([paths[at - 1], paths[at]]);
    if (at >= 3) edges.push([paths[at - 3], paths[at]]);
    if (at % 4 === 0 && at + 7 < fileCount) edges.push([paths[at], paths[at + 7]]);
  }
  for (const group of cycles) edges.push(...group.edges);
  return { schema: 'metrics/v1', files, edges, cycles, clones: [] };
}

test('the page stays inside its size budget on a 3 000-file slice', () => {
  const html = render(syntheticSlice(3000, 50));
  const bytes = Buffer.byteLength(html, 'utf8');
  assert.ok(bytes <= 1.2 * 1024 * 1024, `${bytes} bytes is over the 1.2 MB budget`);
  assert.equal(render(syntheticSlice(3000, 50)), html, 'the synthetic page is deterministic too');
});

// --- the panel opens for every node, including one with no neighbours ----------
//
// The page's own script, run in the small DOM of test/fixtures/dom-shim.js, because
// the defect was in what a click does. The empty row used to be built through
// `el('div', 'nil', '\u2014')`, and `el` takes (tag, attributes, parent): the class
// string was iterated as the attribute bag and the dash was handed in as the parent,
// so the click threw before `panel.classList.add('open')` ever ran. On the default
// cycles view that was 253 of 298 node clicks opening nothing at all.

const neighbourSlice = {
  schema: 'metrics/v1',
  files: ['src/alpha.ts', 'src/beta.ts', 'src/gamma.ts', 'src/lonely.ts'].map((path) => ({
    path,
    language: 'typescript',
    loc: 10,
    rloc: 8,
    dup_lines: null,
    in_cycle: false,
    complexity: null,
    logic_complexity: null,
    long_method: null,
    max_cx_per_fn: null,
  })),
  // alpha imports beta, beta imports gamma: alpha and gamma have one side empty,
  // beta has both, and lonely.ts imports nothing and is imported by nothing.
  edges: [['src/alpha.ts', 'src/beta.ts'], ['src/beta.ts', 'src/gamma.ts']],
  cycles: [],
  clones: [],
};
const NODE = { alpha: 0, beta: 1, gamma: 2, lonely: 3 };

function openPanelOn(nodeId) {
  const page = loadPage(render(neighbourSlice));
  page.clickTab('files');
  page.clickNode(nodeId);
  return page;
}

function rowsOf(page, side) {
  return page.document.getElementById(side).childNodes;
}

test('a node with no imports and no importers opens the panel with a dash on both sides', () => {
  const page = openPanelOn(NODE.lonely);
  assert.ok(page.document.getElementById('panel').classList.contains('open'), 'the panel opens');
  for (const side of ['pout', 'pin']) {
    const rows = rowsOf(page, side);
    assert.equal(rows.length, 1, `${side} carries exactly one row`);
    assert.equal(rows[0].className, 'empty', `${side} row is the muted empty row`);
    assert.equal(rows[0].textContent, '\u2014', `${side} shows the dash`);
    assert.equal(rows[0].namespaceURI, 'http://www.w3.org/1999/xhtml', `${side} row is an HTML element, not SVG`);
  }
});

test('a node with one side populated lists it and shows the dash on the other', () => {
  const page = openPanelOn(NODE.gamma);
  const out = rowsOf(page, 'pout');
  const into = rowsOf(page, 'pin');
  assert.equal(out.length, 1, 'the empty side carries one row');
  assert.equal(out[0].className, 'empty', 'and it is the dash row');
  assert.equal(out[0].textContent, '\u2014', 'a dash, because gamma imports nothing');
  assert.equal(into.length, 1, 'the populated side carries one row');
  assert.equal(into[0].className, 'it', 'a neighbour row');
  assert.equal(into[0].childNodes[0].textContent, 'src/beta.ts', 'and it names the importer');
});

test('a normal node lists its neighbours on both sides', () => {
  const page = openPanelOn(NODE.beta);
  const out = rowsOf(page, 'pout');
  const into = rowsOf(page, 'pin');
  assert.deepEqual(out.map((row) => row.childNodes[0].textContent), ['src/gamma.ts'], 'what beta imports');
  assert.deepEqual(into.map((row) => row.childNodes[0].textContent), ['src/alpha.ts'], 'who imports beta');
  assert.ok(page.document.getElementById('panel').classList.contains('open'), 'the panel is open');
});

// --- one palette, the pilot's graph pages' one --------------------------------
//
// Verbatim from the owner's pilot, %TEMP%\opencode\depgraph-pilot\graph-modules-map.html
// (the same :root in the other five graph pages). The ship before this one carried the
// pilot's *summary* page palette in the CSS while the canvas drew the graph template's
// colours, so the legend and the drawing disagreed.
const PILOT_ROOT = ':root{--bg:#0d1117;--panel:#161b22;--line:#2b333d;--fg:#e6edf3;--mut:#8b949e;--acc:#58a6ff;--bad:#f85149;--in:#3fb950;--out:#f0883e}';

test('the graph page carries the pilot graph palette, verbatim', () => {
  const html = render(sampleSlice);
  const root = (html.match(/:root\{[^}]*\}/) || [])[0];
  assert.equal(root, PILOT_ROOT, 'the palette is the graph pages\' own, not the summary page\'s');
});

test('the legend and the drawing take their colours from that one palette', () => {
  const html = render(sampleSlice);
  const root = html.match(/:root\{[^}]*\}/)[0];
  const palette = Object.fromEntries([...root.matchAll(/--([a-z]+):(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));

  const legend = [...html.matchAll(/<i style="border-color:(#[0-9a-f]{6})[^"]*"><\/i>/g)].map((m) => m[1]);
  assert.deepEqual(legend, [palette.in, palette.out, palette.bad], 'import, export and problem link wear the palette');
  assert.notEqual(legend[1], legend[0], 'export is not painted in the import colour');

  const map = html.match(/var C = \{([\s\S]*?)\};/);
  assert.ok(map, 'the drawing keeps one colour map');
  const drawn = Object.fromEntries([...map[1].matchAll(/([a-z]+): '(#[0-9a-f]{6})'/g)].map((m) => [m[1], m[2]]));
  for (const name of ['bg', 'panel', 'line', 'fg', 'mut', 'acc', 'bad', 'in', 'out']) {
    assert.equal(drawn[name], palette[name], `the drawing's ${name} is the palette's ${name}`);
  }

  // No second palette: every colour is the nine, the pilot's eight folder hues, a
  // neutral the pilot's own stylesheet uses, or the brand mark's three
  // (src/consumers/brand.js).
  const hues = [...(html.match(/var COLORS = \[([^\]]*)\]/) || [])[1]?.matchAll(/'(#[0-9a-f]{6})'/g) || []].map((m) => m[1]);
  const allowed = new Set([...Object.values(palette), ...hues, '#21262d', '#5b6572', '#7d8590', '#ffb3af', '#1c2128', '#f5f5f5', '#111111', '#d79702']);
  const used = new Set([...html.matchAll(/#([0-9a-f]{6})(?:[0-9a-f]{2})?\b/gi)].map((m) => `#${m[1].toLowerCase()}`));
  assert.deepEqual([...used].filter((hex) => !allowed.has(hex)), [], 'nothing invented in the stylesheet or the script');
});

test('a block carries its folder hue, filled thin enough to see the links through it', () => {
  const html = render(sampleSlice);
  assert.match(html, /var COLORS = \['#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#14b8a6', '#ef4444', '#eab308', '#ec4899'\]/, 'the pilot\'s eight folder hues, in its order');
  assert.ok(html.includes("fill: n.color + '2b'"), 'the SVG block is filled at 17 %, so an edge behind it still reads');
  assert.ok(html.includes("ctx.fillStyle = n.color + '2b'"), 'the canvas block is filled the same way');
  assert.ok(html.includes('stroke: n.color'), 'and the stroke carries the hue at full strength');
  assert.ok(!html.includes('fill: C.panel'), 'a flat panel-coloured block is a hole in the graph');
});

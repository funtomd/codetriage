// The human page: one self-contained document that carries both halves of the slice -
// the picture the owner's pilot drew and the tables behind it - in the pilot's own
// styling. Like html.js it is a pure function of the slice - no clock, no machine
// path, no external reference - and the data is embedded once, as JSON, so the page
// works offline and two renders of one slice are byte-identical.
//
// This file owns the page shell, the palette and the interaction; html.js contributes
// the tables and hands them over as the report section.
//
// Four levels read that one payload: files (the full edge set), modules and areas
// (the same files folded onto their folder), and cycles (the groups of slice.cycles
// with the edges the outside pulls on them, and the cuts that would break them).
// Problem edges - an import that closes a cycle - are marked on the whole map, not
// only in the cycles level, so a reader can see where the module layer breaks.
//
// The page is the owner's pilot (depgraph-pilot) with the library's data behind it:
// its dark page, its block per node with the name inside, its folder colours, its red
// dot on a node in a cycle, its red dashed edge for an import that closes one, its
// layers left to right, its hover that fades every other node to a ghost, its
// sidebar that lists what a node takes and who takes from it, and its tooltip.

import { externalImporterCounts } from '../core/graph.js';
import { rank } from '../core/rank.js';
import { areaOf, dirOf, moduleOf } from '../core/fold.js';
import { MARK } from './brand.js';
import pkg from '../../package.json' with { type: 'json' };

// A row is an array, not an object: 3 090 files of named keys cost megabytes in a
// file that ships next to triage.html. The order is fixed here and read by the
// page through the same list it is serialised with.
const FIELDS = ['path', 'score', 'loc', 'rloc', 'dup_lines', 'in_cycle', 'complexity', 'logic_complexity', 'long_method', 'max_cx_per_fn'];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function comparePaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function fmtInt(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

// A level folds a file onto its folder: the first two segments are an area, the first
// three a module. The fold itself lives in core/fold.js, which report=group reads too,
// so the page and the report cannot disagree about which folder a file belongs to. The
// page's script carries no fold of its own: it reads the folder, area and module keys
// this file computes, by index.

// The one payload the page renders from: files in path order (a node is an index
// into that list), edges and groups as index pairs. A pair that names a path the
// slice does not carry is dropped rather than drawn as a node with no row. An edge
// carries a third element: 1 when the two ends sit in the same cycle group, i.e.
// the import closes a cycle.
function payload(slice) {
  const ranked = rank(slice);
  const scoreOf = new Map(ranked.files.map((file) => [file.path, file.score]));
  const rows = [...(slice.files ?? [])].sort((a, b) => comparePaths(a.path, b.path));
  const index = new Map(rows.map((file, at) => [file.path, at]));

  const areas = [...new Set(rows.map((file) => areaOf(file.path)))].sort(comparePaths);
  const modules = [...new Set(rows.map((file) => moduleOf(file.path)))].sort(comparePaths);
  const areaAt = new Map(areas.map((key, at) => [key, at]));
  const moduleAt = new Map(modules.map((key, at) => [key, at]));
  // The files level clusters by the whole folder, so its folder per file and the parent
  // of every folder come from the same fold: the page must not re-derive them.
  const dirs = [...new Set(rows.map((file) => dirOf(file.path)))].sort(comparePaths);
  const dirAt = new Map(dirs.map((key, at) => [key, at]));
  const dirParent = dirs.map((dir) => (dir === '.' ? dirAt.get(dir) : dirAt.get(dirOf(dir)) ?? -1));

  const files = rows.map((file) => [
    file.path,
    scoreOf.get(file.path) ?? null,
    file.loc ?? null,
    file.rloc ?? null,
    file.dup_lines ?? null,
    file.in_cycle ?? null,
    file.complexity ?? null,
    file.logic_complexity ?? null,
    file.long_method ?? null,
    file.max_cx_per_fn ?? null,
  ]);

  const edges = [];
  // The slice's own cycle groups are the one source of "problem": an edge is
  // problematic when both ends sit in the same group of two or more files, or when a
  // file imports itself. Nothing here detects a cycle a second time - group members
  // and edges are read, not recomputed.
  const groupAt = new Map();
  (slice.cycles ?? []).forEach((group, at) => {
    const members = group.members ?? [];
    if (members.length < 2) return;
    for (const member of members) if (!groupAt.has(member)) groupAt.set(member, at);
  });

  for (const edge of slice.edges ?? []) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const from = index.get(edge[0]);
    const to = index.get(edge[1]);
    if (from === undefined || to === undefined) continue;
    const problem = from === to || (groupAt.has(edge[0]) && groupAt.get(edge[0]) === groupAt.get(edge[1]));
    edges.push([from, to, problem ? 1 : 0]);
  }

  const groups = (slice.cycles ?? []).map((group) => ({
    id: group.id ?? null,
    kind: group.kind ?? 'module',
    members: (group.members ?? []).map((member) => index.get(member)).filter((at) => at !== undefined),
    edges: (group.edges ?? []).map((edge) => [index.get(edge[0]), index.get(edge[1])]).filter((edge) => edge[0] !== undefined && edge[1] !== undefined),
    cuts: Array.isArray(group.cuts)
      ? group.cuts.map((cut) => ({ edge: [index.get(cut.edge[0]), index.get(cut.edge[1])], components: cut.components, largest: cut.largest })).filter((cut) => cut.edge[0] !== undefined && cut.edge[1] !== undefined)
      : null,
    externalImporters: (() => {
      const counts = externalImporterCounts(group.members ?? [], slice.edges ?? []);
      return (group.members ?? []).map((member) => [index.get(member), counts[member] ?? 0]).filter((entry) => entry[0] !== undefined);
    })(),
  }));

  const fileArea = rows.map((file) => areaAt.get(areaOf(file.path)));
  const fileModule = rows.map((file) => moduleAt.get(moduleOf(file.path)));
  const fileDir = rows.map((file) => dirAt.get(dirOf(file.path)));

  return { fields: FIELDS, files, edges, groups, areas, modules, dirParent, fileArea, fileModule, fileDir };
}

export function render(slice, report = '') {
  const data = payload(slice);
  // `<` is escaped so no path or warning can close the block early; JSON.parse
  // reads the escape back unchanged.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>codetriage</title>
<style>
:root{--bg:#0d1117;--panel:#161b22;--line:#2b333d;--fg:#e6edf3;--mut:#8b949e;--acc:#58a6ff;--bad:#f85149;--in:#3fb950;--out:#f0883e}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--fg);font:15px/1.55 -apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
#app{display:grid;grid-template-rows:auto 1fr;height:100%}
header{padding:11px 14px;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:center;flex-wrap:wrap;background:var(--panel)}
.brand{display:flex;align-items:center;gap:9px;flex:0 0 auto}
h1{font-size:17px;margin:0;font-weight:600;white-space:nowrap}
svg.mark{width:28px;height:28px;flex:0 0 auto}
.ver{font-size:12px;font-weight:400;color:var(--mut);margin-left:6px}
.sub{color:var(--mut);font-size:13px;flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tools{margin-left:auto;display:flex;gap:7px;align-items:center;flex-wrap:wrap}
input[type=search]{background:var(--bg);border:1px solid var(--line);color:var(--fg);border-radius:7px;padding:6px 10px;width:176px;font:inherit;font-size:13px}
input[type=search]:focus{outline:1px solid var(--acc);border-color:var(--acc)}
button{background:#21262d;border:1px solid var(--line);color:var(--fg);border-radius:7px;padding:6px 8px;font:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
button:hover{border-color:var(--acc);color:var(--acc)}
button.on{border-color:var(--bad);color:var(--bad)}
button[hidden]{display:none}
button:focus-visible,input:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.views{display:flex;gap:5px;flex-wrap:wrap}
#stage{position:relative;overflow:hidden;cursor:grab}
#stage.dragging{cursor:grabbing}
svg{width:100%;height:100%;display:block;touch-action:none}
#gl{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
#gl[hidden]{display:none}
.node rect{stroke-width:1.2;transition:opacity .12s}
.node text{pointer-events:none;font-size:11px;fill:var(--fg);dominant-baseline:middle;font-weight:500}
.node .t{opacity:0;transition:opacity .12s}
#vp.tiny .node text{display:none}
#vp.deep .node .t{opacity:1}
.node .dot{pointer-events:none}
.edge{fill:none;stroke:#7d8590;stroke-width:1.1;opacity:.32;transition:opacity .12s,stroke .12s}
#vp.bulk .node rect,#vp.bulk .edge{transition:none}
#vp.bulk .edge{stroke-width:1}
.edge.back{stroke-dasharray:5 3}
.edge.bad{stroke:var(--bad);stroke-width:1.7;stroke-dasharray:6 4;opacity:.75}
.dim{opacity:.05!important}
.node.on rect{stroke:#fff;stroke-width:2}
.edge.hot{stroke-width:2.1;opacity:1}
.edge.hot.out{stroke:var(--in)}
.edge.hot.in{stroke:var(--out)}
.edge.hot.bad{stroke:var(--bad);stroke-width:2.4;stroke-dasharray:7 4}
.hull{fill:rgba(88,166,255,.05);stroke:rgba(88,166,255,.3);stroke-width:1;stroke-dasharray:5 4}
.hullname{fill:var(--mut);font-size:10.5px;text-anchor:middle}
.cut{fill:none;stroke:var(--out);stroke-width:1.5;stroke-dasharray:5 3;opacity:.85}
.cutname{fill:var(--out);font-size:10.5px;text-anchor:middle;dominant-baseline:middle}
#tip{position:absolute;pointer-events:none;background:#1c2128f2;border:1px solid var(--line);border-radius:8px;padding:7px 10px;font-size:12px;max-width:430px;opacity:0;transition:opacity .1s}
#tip b{color:var(--acc)}
#tip .bad{color:var(--bad)}
aside{position:absolute;top:0;right:0;width:370px;max-width:100%;height:100%;background:var(--panel);border-left:1px solid var(--line);transform:translateX(100%);transition:transform .18s;display:flex;flex-direction:column}
aside.open{transform:none}
aside .hd{padding:12px 14px;border-bottom:1px solid var(--line)}
aside .hd .p{color:var(--mut);font-size:11.5px;word-break:break-all;margin-top:3px}
aside .bd{overflow:auto;padding:10px 14px 20px}
aside h3{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);margin:16px 0 8px;font-weight:600}
aside h3 .hint{text-transform:none;letter-spacing:0;font-weight:400;color:#5b6572;font-size:11.5px}
aside .it{padding:5px 8px;border-radius:6px;cursor:pointer;font-size:12.5px;display:flex;gap:8px;align-items:baseline}
aside .it:hover{background:#21262d;color:var(--acc)}
aside .it .d{color:var(--mut);font-size:11px;margin-left:auto;white-space:nowrap}
aside .it.badp{color:#ffb3af}
aside .empty{color:var(--mut);font-size:12px}
.stat{display:flex;gap:14px;margin-top:8px;font-size:12px;color:var(--mut);flex-wrap:wrap}
.stat b{color:var(--fg)}
dl{display:grid;grid-template-columns:auto 1fr;gap:.28rem 1rem;margin:.5rem 0 0;font-size:12px}
dt{color:var(--mut)}
dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.footnote{position:absolute;left:14px;bottom:10px;color:#5b6572;font-size:11.5px;max-width:calc(100% - 400px);pointer-events:none}
.legend{position:absolute;left:14px;top:10px;background:#161b22d9;border:1px solid var(--line);border-radius:9px;padding:8px 11px;font-size:11.5px;color:var(--mut);display:flex;flex-direction:column;gap:4px;pointer-events:none}
.legend i{display:inline-block;width:26px;height:0;border-top:2px solid;margin-right:7px;vertical-align:middle}
.blank{position:absolute;inset:0;display:grid;place-content:center;gap:.3rem;text-align:center;color:var(--mut);pointer-events:none}
.blank[hidden]{display:none}
.report{overflow:auto;padding:22px 14px 60px;background:var(--bg);font-size:14px}
.report h2{font-size:16px;margin:26px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line);font-weight:600}
.report h2:first-child{margin-top:0}
.report h2 .hint{font-size:12px;font-weight:400;color:var(--mut);margin-left:10px}
.report p{margin:6px 0;color:var(--mut)}
.report table{width:100%;border-collapse:collapse;margin:8px 0;font-size:13px}
.report th,.report td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--line)}
.report th{color:var(--mut);font-weight:500}
.report ul{margin:6px 0;padding-left:20px}
.report li{margin:3px 0;font-size:13px}
.report #files td:nth-child(2),.report #files td:nth-child(3),.report #files td:nth-child(4),.report #files td:nth-child(6){text-align:right;font-variant-numeric:tabular-nums}
/* The two small tables read as lists, not as a page-wide grid: a column of statuses
   a thousand pixels from its analyzer is a wall. */
.report #analyzers table,.report #weights table{max-width:760px}
/* The heat: one band per urgency, read down the sorted list. One hue, two strengths,
   so the ramp is a shade of the page's own bad colour and not a third palette. */
.report tr.hot>td{background:rgba(248,81,73,.13)}
.report tr.warm>td{background:rgba(248,81,73,.05)}
.report tr.hot>td:last-child{color:#ffb3af;font-weight:600}
.report .cyc{color:var(--bad)}
.report .red{color:var(--bad)}
.report .num{text-align:right;font-variant-numeric:tabular-nums}
@media (max-width:640px){
  header{padding:9px 12px;gap:8px}
  .sub{flex:1 0 100%;white-space:normal;overflow:visible}
  .report{padding:16px 12px 40px}
  .tools{width:100%;margin-left:0}
  input[type=search]{width:100%;order:-1}
  aside{width:100%}
  .legend,.footnote{display:none}
}
@media (prefers-reduced-motion:reduce){aside,#tip{transition:none}}
</style>
</head>
<body>
<div id="app">
  <header>
    <div class="brand">${MARK}<h1>codetriage<span class="ver">${esc(pkg.version)}</span></h1></div>
    <div class="sub" id="caption"></div>
    <div class="tools">
      <input id="q" type="search" placeholder="search a path or a name" aria-label="search a path or a name">
      <div class="views" role="tablist" aria-label="graph view">
        <button type="button" role="tab" data-view="areas" aria-selected="false">areas</button>
        <button type="button" role="tab" data-view="modules" aria-selected="false">module map</button>
        <button type="button" role="tab" data-view="modfiles" aria-selected="false">all modules</button>
        <button type="button" role="tab" data-view="tangle" aria-selected="false">tangle</button>
        <button type="button" role="tab" data-view="files" aria-selected="false">files</button>
        <button type="button" role="tab" data-view="cycles" aria-selected="true">cycles</button>
        <button type="button" role="tab" id="reportTab" aria-selected="false">report</button>
      </div>
      <button type="button" id="onlyBad" title="keep only the problematic links on screen">only problematic</button>
      <button type="button" id="back" hidden>&#8592; back</button>
      <button type="button" id="fit">fit</button>
      <button type="button" id="reset">reset</button>
    </div>
  </header>
  <div id="stage">
    <svg id="svg" aria-label="Import graph. Click a node for its connections."><defs id="defs"></defs><g id="vp"></g></svg>
    <canvas id="gl" hidden aria-label="Import graph. Click a node for its connections."></canvas>
    <div class="legend">
      <div><i style="border-color:#3fb950"></i>import &#8212; what this node takes</div>
      <div><i style="border-color:#f0883e"></i>export &#8212; who takes from it</div>
      <div><i style="border-color:#f85149;border-top-style:dashed"></i>problem link (in a cycle)</div>
    </div>
    <div id="tip"></div>
    <aside id="panel">
      <div class="hd">
        <div id="ptitle" style="font-weight:600"></div>
        <div class="p" id="ppath"></div>
        <div class="stat"><span>import: <b id="pce">0</b></span><span>export: <b id="pca">0</b></span></div>
      </div>
      <div class="bd">
        <h3>Import <span class="hint">what this node takes</span></h3><div id="pout"></div>
        <h3>Export <span class="hint">who takes from it</span></h3><div id="pin"></div>
        <div id="pmore"></div>
      </div>
    </aside>
    <div class="footnote" id="note"></div>
    <div class="blank" id="blank" hidden><strong>No import cycles in this slice</strong><span>The other levels are still there.</span></div>
  </div>
  <section class="report" id="report" hidden></section>
</div>
<template id="report-src">${report}</template>
<script type="application/json" id="data">${json}</script>
<script>
(function () {
  'use strict';

  var DATA = JSON.parse(document.getElementById('data').textContent);
  var FILES = DATA.files, EDGES = DATA.edges, GROUPS = DATA.groups;
  var AREAS = DATA.areas, MODULES = DATA.modules, FILE_AREA = DATA.fileArea, FILE_MODULE = DATA.fileModule;
  var DIR_PARENT = DATA.dirParent, FILE_DIR = DATA.fileDir;
  var I = {};
  DATA.fields.forEach(function (f, n) { I[f] = n; });

  // Focus is the neighbourhood of one node: two steps out, both directions, capped.
  var FOCUS_DEPTH = 2, FOCUS_NODES = 120, FOCUS_EDGES = 400;

  var svg = document.getElementById('svg');
  // The namespace comes off the element the parser already made, so the page never
  // spells a URL and never reaches for one.
  var NS = svg.namespaceURI;
  var vp = document.getElementById('vp');
  var defs = document.getElementById('defs');
  var stage = document.getElementById('stage');
  var tip = document.getElementById('tip');
  var panel = document.getElementById('panel');
  var noteEl = document.getElementById('note');
  var captionEl = document.getElementById('caption');
  var blankEl = document.getElementById('blank');
  var backEl = document.getElementById('back');
  var onlyBadEl = document.getElementById('onlyBad');
  var searchEl = document.getElementById('q');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));

  var tx = 0, ty = 0, sc = 1, selected = null, onlyBad = false;
  var view = null, focus = null, level = 'cycles', query = '';
  var nodeEls = [], edgeEls = [], byId = null, outMap = null, inMap = null, badAdj = null;

  // The pilot's graph pages carry one palette, and the drawing reads only that one:
  // the legend, the SVG and the canvas take their colours from here, so a legend line
  // and the stroke it explains are the same value.
  var C = {
    bg: '#0d1117', panel: '#161b22', line: '#2b333d', fg: '#e6edf3', mut: '#8b949e',
    acc: '#58a6ff', bad: '#f85149', in: '#3fb950', out: '#f0883e', edge: '#7d8590',
  };

  // A block carries its folder's hue, filled at 17 % so the links behind it stay
  // visible: a solid block is a hole in the graph. The pilot took md5 of the first
  // four segments mod 8; FNV-1a is the same idea without a hash library, and it is
  // just as stable across runs.
  var COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#14b8a6', '#ef4444', '#eab308', '#ec4899'];

  function colorFor(path) {
    var key = String(path).split('/').slice(0, 4).join('/');
    var hash = 2166136261;
    for (var i = 0; i < key.length; i += 1) { hash ^= key.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return COLORS[(hash >>> 0) % COLORS.length];
  }

  function el(tag, attrs, parent) {
    var node = document.createElementNS(NS, tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function truncate(s, w) {
    var max = Math.max(6, Math.floor((w - 18) / 6.4));
    return s.length > max ? s.slice(0, max - 1) + '\\u2026' : s;
  }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function fmt(v) { return v === null || v === undefined ? '-' : (typeof v === 'number' ? String(Math.round(v * 1000) / 1000).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' ') : String(v)); }
  function fmtInt(n) { return String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' '); }
  function baseOf(p) { var k = p.lastIndexOf('/'); return k < 0 ? p : p.slice(k + 1); }
  function pathOf(i) { return FILES[i][I.path]; }
  function inCycle(i) { return FILES[i][I.in_cycle] === true; }
  function shortName(t) { return t.length > 26 ? t.slice(0, 12) + '\\u2026' + t.slice(-12) : t; }
  // The folder, area and module a row belongs to are the ones core/fold.js produced and
  // the payload carries by index: the page never folds a path itself, so a level here
  // cannot drift from report=group.
  function moduleOfRow(i) { return MODULES[FILE_MODULE[i]]; }

  // --- the four levels ---------------------------------------------------------

  // The pilot's layered layout, kept as it was: one column per dependency depth, the
  // nodes of a column stacked by name, a column as wide as its longest name.
  function layered(nodes, edges) {
    var order = nodes.slice().sort(function (a, b) { return a.label < b.label ? -1 : a.label > b.label ? 1 : 0; });
    var lvl = {};
    order.forEach(function (n) { lvl[n.id] = 0; });
    for (var pass = 0; pass < Math.min(order.length, 12); pass += 1) {
      var changed = false;
      edges.forEach(function (e) {
        var next = Math.min(lvl[e.s] + 1, 10);
        if (next > lvl[e.t]) { lvl[e.t] = next; changed = true; }
      });
      if (!changed) break;
    }
    var by = {}, keys = [];
    order.forEach(function (n) {
      var k = lvl[n.id];
      if (!by[k]) { by[k] = []; keys.push(k); }
      by[k].push(n);
    });
    keys.sort(function (a, b) { return a - b; });

    // The pilot laid a whole level out as one column because it drew forty nodes
    // across three levels. A level here can hold ninety, and one column of ninety is
    // a strip that fits at a fifth: a level taller than the stage wraps into further
    // columns of the same width, so every pilot constant still holds.
    var NH = 26, GAP = 12;
    var maxRows = Math.max(8, Math.floor(((stage.clientHeight || 800) - 200) / (NH + GAP)));
    var columns = [];
    keys.forEach(function (k) {
      for (var at = 0; at < by[k].length; at += maxRows) columns.push(by[k].slice(at, at + maxRows));
    });

    var x = 40, rows = 0;
    columns.forEach(function (column) {
      var w = 160;
      column.forEach(function (n) { w = Math.max(w, Math.min(340, n.label.length * 7 + 30)); });
      column.width = w;
      x += w + 120;
      rows = Math.max(rows, column.length);
    });
    var width = x + 40;
    var height = Math.max(420, 160 + rows * (NH + GAP));
    x = 40;
    columns.forEach(function (column) {
      var total = column.length * NH + (column.length - 1) * GAP;
      var y0 = 120 + (height - 200 - total) / 2;
      column.forEach(function (n, at) {
        n.x = x;
        n.y = y0 + at * (NH + GAP);
        n.w = column.width;
        n.h = NH;
      });
      x += column.width + 120;
    });
    return { nodes: nodes, edges: edges, w: width, h: height, mode: 'blocks', route: 'ports' };
  }

  // The pilot's circular layout, kept for the tangle: one ring, the group's own
  // imports around it, so a cycle reads as a ring instead of a column of arcs.
  function circular(nodes, edges) {
    var n = Math.max(1, nodes.length);
    var R = Math.max(200, n * 32);
    var cx = R + 200, cy = R + 120;
    nodes.forEach(function (node, at) {
      var angle = 2 * Math.PI * at / n - Math.PI / 2;
      var w = Math.max(160, Math.min(300, node.label.length * 7 + 30));
      node.w = w;
      node.h = 26;
      node.x = Math.round(cx + R * Math.cos(angle) - w / 2);
      node.y = Math.round(cy + R * Math.sin(angle) - 13);
    });
    return { nodes: nodes, edges: edges, w: cx * 2, h: cy * 2, mode: 'blocks', route: 'ports' };
  }

  function foldLevel(keys, indexOf, layout) {
    var nodes = keys.map(function (key, at) {
      var parts = key.split('/');
      return {
        id: at, path: key, key: key,
        label: key === '.' ? '(root)' : shortName(parts.length > 2 ? '\\u2026/' + parts.slice(-2).join('/') : key),
        x: 0, y: 0, w: 160, h: 26, color: colorFor(key), cyc: 0, ce: 0, ca: 0, files: 0, depth: 0,
      };
    });
    FILES.forEach(function (row, at) {
      var slot = nodes[indexOf[at]];
      if (!slot) return;
      slot.files += 1;
      if (row[I.in_cycle] === true) slot.cyc += 1;
    });
    var edges = [], seen = {};
    EDGES.forEach(function (e) {
      var a = indexOf[e[0]], b = indexOf[e[1]];
      if (a === undefined || b === undefined || a === b) return;
      var k = a + ':' + b, pair = seen[k];
      if (pair) { if (e[2] === 1) pair.bad = 1; return; }
      pair = { s: a, t: b, bad: e[2] === 1 ? 1 : 0 };
      seen[k] = pair;
      edges.push(pair);
    });
    edges.forEach(function (e) { nodes[e.s].ce += 1; nodes[e.t].ca += 1; });
    return (layout === 'circular' ? circular : layered)(nodes, edges);
  }

  // A level over a set of files instead of folders: the module files, the tangle, one
  // module's own files. The edges are the slice's own, kept where both ends are in.
  function fileSetLevel(ids, layout) {
    var nodes = ids.map(function (fileId, n) {
      return {
        id: n, file: fileId, path: pathOf(fileId), label: shortName(baseOf(pathOf(fileId))),
        x: 0, y: 0, w: 160, h: 26, color: colorFor(pathOf(fileId)), cyc: inCycle(fileId) ? 1 : 0, ce: 0, ca: 0, files: 1,
      };
    });
    var at = {};
    ids.forEach(function (fileId, n) { at[fileId] = n; });
    var edges = [];
    EDGES.forEach(function (e) {
      if (e[0] === e[1]) return;
      if (at[e[0]] === undefined || at[e[1]] === undefined) return;
      edges.push({ s: at[e[0]], t: at[e[1]], bad: e[2] === 1 ? 1 : 0 });
    });
    edges.forEach(function (e) { nodes[e.s].ce += 1; nodes[e.t].ca += 1; });
    return (layout === 'circular' ? circular : layered)(nodes, edges);
  }

  // The module layer: <x>/modules/<name> when the repository has one (the pilot's
  // src/modules), otherwise null and the generic three-segment fold is used.
  function moduleLayerKeys() {
    var seen = {};
    FILES.forEach(function (row, at) {
      var key = moduleOfRow(at);
      if (/\\/modules\\/[^/]+$/.test(key) || /^modules\\/[^/]+$/.test(key)) seen[key] = true;
    });
    var keys = Object.keys(seen).sort();
    return keys.length ? keys : null;
  }

  function layerIndex(keys) {
    var at = {}, index = [];
    keys.forEach(function (key, i) { at[key] = i; });
    FILES.forEach(function (row, i) { index[i] = at[moduleOfRow(i)]; });
    return index;
  }

  function moduleFiles() {
    var ids = [];
    FILES.forEach(function (row, at) { if (/\\.module\\.ts$/.test(row[I.path])) ids.push(at); });
    return ids;
  }

  function levelOf(name) {
    if (name === 'areas') return foldLevel(AREAS, FILE_AREA);
    if (name === 'modules') {
      var layer = moduleLayerKeys();
      return layer ? foldLevel(layer, layerIndex(layer)) : foldLevel(MODULES, FILE_MODULE);
    }
    if (name === 'modfiles') {
      var files = moduleFiles();
      // A repository with no NestJS-style module files gets the module layer instead
      // of a blank page; the caption says which one is on screen.
      return files.length ? fileSetLevel(files) : levelOf('modules');
    }
    if (name === 'tangle') {
      var cyclic = moduleFiles().filter(function (id) { return inCycle(id); });
      if (cyclic.length) return fileSetLevel(cyclic, 'circular');
      var layer = moduleLayerKeys();
      var keys = layer || MODULES;
      var index = layer ? layerIndex(layer) : FILE_MODULE;
      var inCycleKeys = keys.filter(function (key) {
        return FILES.some(function (row, at) { return moduleOfRow(at) === key && row[I.in_cycle] === true; });
      });
      if (!inCycleKeys.length) return levelOf('modules');
      return foldLevel(inCycleKeys, index, 'circular');
    }
    if (name === 'files') return filesLevel();
    return cyclesLevel();
  }

  // One module opened whole: its own files and the links among them.
  function moduleLevel(key) {
    var ids = [];
    FILES.forEach(function (row, at) { if (moduleOfRow(at) === key) ids.push(at); });
    if (!ids.length) return null;
    return fileSetLevel(ids);
  }

  // The whole repository, as the library has always drawn it: every file in its
  // folder's cluster, ordered inside the cluster by the golden angle so a file keeps
  // its place between reloads.
  function filesLevel() {
    var slots = {}, dirs = [];
    FILES.forEach(function (row, at) {
      var dir = FILE_DIR[at];
      var slot = slots[dir];
      if (!slot) { slot = slots[dir] = { dir: dir, files: [], x: 0, y: 0, r: 1 }; dirs.push(slot); }
      slot.files.push(at);
    });
    var prng = (function (a) {
      return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        var t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
    })(7);
    var centres = {};
    dirs.forEach(function (slot) {
      var parent = DIR_PARENT[slot.dir];
      var centre = centres[parent] || (centres[parent] = { x: (prng() - 0.5) * 1100, y: (prng() - 0.5) * 800 });
      slot.x = centre.x + (prng() - 0.5) * 140;
      slot.y = centre.y + (prng() - 0.5) * 140;
      slot.r = Math.min(18, 4.5 + Math.sqrt(slot.files.length) * 2.4);
    });
    var cx = 0, cy = 0;
    dirs.forEach(function (slot) { cx += slot.x; cy += slot.y; });
    cx = dirs.length ? cx / dirs.length : 0;
    cy = dirs.length ? cy / dirs.length : 0;

    var nodes = [], i;
    dirs.forEach(function (slot) {
      var sx = cx + (slot.x - cx) * 5, sy = cy + (slot.y - cy) * 5;
      var count = slot.files.length, reach = 5.2 * Math.sqrt(count);
      for (i = 0; i < count; i += 1) {
        var at = slot.files[i];
        var angle = i * 2.399963;
        var dist = reach * Math.sqrt((i + 0.5) / count);
        var size = 2 * (3.4 + Math.sqrt(num(FILES[at][I.rloc])) * 0.42) * 0.85;
        nodes[at] = {
          id: at, path: FILES[at][I.path], label: baseOf(FILES[at][I.path]),
          x: sx + Math.cos(angle) * dist - size / 2, y: sy + Math.sin(angle) * dist - size / 2,
          w: size, h: size, color: colorFor(FILES[at][I.path]), cyc: inCycle(at) ? 1 : 0, ce: 0, ca: 0,
        };
      }
    });
    var edges = [];
    EDGES.forEach(function (e) {
      if (!nodes[e[0]] || !nodes[e[1]]) return;
      edges.push({ s: e[0], t: e[1], bad: e[2] === 1 ? 1 : 0 });
      nodes[e[0]].ce += 1;
      nodes[e[1]].ca += 1;
    });
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    nodes.forEach(function (n) {
      if (!n) return;
      minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w); maxY = Math.max(maxY, n.y + n.h);
    });
    if (!isFinite(minX)) { minX = minY = 0; maxX = maxY = 1; }
    nodes.forEach(function (n) { if (n) { n.x -= minX - 40; n.y -= minY - 40; } });
    return { nodes: nodes.filter(Boolean), edges: edges, w: maxX - minX + 80, h: maxY - minY + 80, mode: 'dots', route: 'centers', bulk: nodes.length > 600 };
  }

  // The cycles level as the library draws it: one ring per group, the edges the
  // outside pulls on it, and the cuts that would break it.
  function cyclesLevel() {
    var order = GROUPS.map(function (g, at) { return { g: g, at: at, n: g.members.length }; })
      .sort(function (a, b) { return b.n - a.n || a.at - b.at; });
    var nodes = [], edges = [], cutLinks = [], cutLabels = [], hulls = [];
    var where = {}, c;
    order.forEach(function (item, at) { item.g.members.forEach(function (m) { where[m] = at; }); });

    var outside = {};
    EDGES.forEach(function (e) {
      var home = where[e[1]];
      if (home === undefined || where[e[0]] === home) return;
      var key = home + ':' + e[0];
      (outside[key] || (outside[key] = { at: home, from: e[0], to: [] })).to.push(e[1]);
    });

    var WIDTH = (stage.clientWidth || 1240) < 760 ? 760 : 1240;
    var x = 0, y = 0, rowH = 0, gap = 90;
    order.forEach(function (item, at) {
      var n = item.n;
      var R = n < 2 ? 0 : Math.max(38, 18 + 7.2 * Math.sqrt(n * 10));
      var box = 2 * R + 170;
      if (x > 0 && x + box > WIDTH) { x = 0; y += rowH + gap; rowH = 0; }
      var cx = x + box / 2, cy = y + box / 2;
      x += box + gap;
      rowH = Math.max(rowH, box);

      var placed = {}, first = nodes.length;
      item.g.members.forEach(function (m, index) {
        var angle = n < 2 ? 0 : -Math.PI / 2 + (index / n) * Math.PI * 2;
        var size = 2 * (3.4 + Math.sqrt(num(FILES[m][I.rloc])) * 0.42);
        var node = {
          id: nodes.length, path: FILES[m][I.path], label: baseOf(FILES[m][I.path]),
          x: cx + Math.cos(angle) * R - size / 2, y: cy + Math.sin(angle) * R - size / 2,
          w: size, h: size, color: colorFor(FILES[m][I.path]), cyc: 1, ce: 0, ca: 0, ext: 0,
        };
        placed[m] = node;
        nodes.push(node);
      });
      item.g.edges.forEach(function (e) {
        var a = placed[e[0]], b = placed[e[1]];
        if (!a || !b) return;
        edges.push({ s: a.id, t: b.id, bad: 1 });
        a.ce += 1; b.ca += 1;
      });
      if (item.g.cuts) {
        item.g.cuts.forEach(function (cut) {
          var a = placed[cut.edge[0]], b = placed[cut.edge[1]];
          if (!a || !b || a === b) return;
          cutLinks.push({ s: a.id, t: b.id });
        });
        var labelled = {};
        item.g.cuts.slice(0, 2).forEach(function (cut) {
          var a = placed[cut.edge[0]], b = placed[cut.edge[1]];
          if (!a || !b || a === b) return;
          var text = cut.components + ' components, largest ' + cut.largest;
          if (labelled[text]) return;
          labelled[text] = true;
          cutLabels.push({ x: a.x + (b.x - a.x) * 0.68 + a.w / 2, y: a.y + (b.y - a.y) * 0.68 + a.h / 2, text: text });
        });
      }
      var ext = 0;
      Object.keys(outside).forEach(function (key) {
        var entry = outside[key];
        if (entry.at !== at) return;
        var target = placed[entry.to[0]];
        if (!target) return;
        var angle = Math.atan2((target.y + target.h / 2) - cy, (target.x + target.w / 2) - cx) + (ext % 3 - 1) * 0.22;
        var dist = R + 66 + (ext % 2) * 16;
        var node = {
          id: nodes.length, path: FILES[entry.from][I.path], label: baseOf(FILES[entry.from][I.path]),
          x: cx + Math.cos(angle) * dist - 4, y: cy + Math.sin(angle) * dist - 4,
          w: 8, h: 8, color: '#5b6572', cyc: 0, ce: 0, ca: 0, ext: 1,
        };
        nodes.push(node);
        entry.to.forEach(function (m) {
          var other = placed[m];
          if (other) edges.push({ s: node.id, t: other.id, bad: 0 });
        });
        nodes[node.id].ce += entry.to.length;
        ext += 1;
      });
      hulls.push({ x: cx, y: cy, r: R + 38, label: 'cycle ' + (at + 1) + ' \\u00b7 ' + n + (n === 1 ? ' file' : ' files') + (item.g.cuts ? ' \\u00b7 ' + item.g.cuts.length + ' cuts' : '') });
      if (nodes.length === first) hulls.pop();
    });
    hulls.forEach(function (h) { h.x += 20; h.y += 20; });
    nodes.forEach(function (n) { n.x += 20; n.y += 20; });
    cutLabels.forEach(function (l) { l.x += 20; l.y += 20; });
    var maxX = 0, maxY = 0;
    nodes.forEach(function (n) { maxX = Math.max(maxX, n.x + n.w); maxY = Math.max(maxY, n.y + n.h); });
    hulls.forEach(function (h) { maxX = Math.max(maxX, h.x + h.r); maxY = Math.max(maxY, h.y + h.r); });
    return { nodes: nodes, edges: edges, cutLinks: cutLinks, cutLabels: cutLabels, hulls: hulls, w: maxX + 20, h: maxY + 20, mode: 'dots', route: 'centers' };
  }

  // The two-step neighbourhood of one node, both directions, laid out the same way.
  function focusOf(base, rootId) {
    var seen = {}, order = [rootId], queue = [rootId], depth = {};
    seen[rootId] = true;
    depth[rootId] = 0;
    var adj = base.adj || {};
    for (var head = 0; head < queue.length; head += 1) {
      var id = queue[head];
      if (depth[id] >= FOCUS_DEPTH) continue;
      var near = adj[id] || [];
      for (var i = 0; i < near.length; i += 1) {
        if (seen[near[i]]) continue;
        seen[near[i]] = true;
        depth[near[i]] = depth[id] + 1;
        order.push(near[i]);
        queue.push(near[i]);
      }
    }
    if (order.length < 2) return null;
    var shown = order.slice(0, FOCUS_NODES);
    var kept = {};
    shown.forEach(function (id) { kept[id] = true; });
    var map = {};
    var nodes = shown.map(function (id, at) {
      map[id] = at;
      var src = base.nodes[id];
      return {
        id: at, path: src.path,
        label: base.mode === 'dots' ? src.path.split('/').slice(-2).join('/') : src.label,
        x: 0, y: 0, w: 160, h: 26, color: src.color, cyc: src.cyc, ce: 0, ca: 0,
      };
    });
    var edges = [];
    for (i = 0; i < base.edges.length && edges.length < FOCUS_EDGES; i += 1) {
      var e = base.edges[i];
      if (!kept[e.s] || !kept[e.t]) continue;
      edges.push({ s: map[e.s], t: map[e.t], bad: e.bad });
    }
    edges.forEach(function (e) { nodes[e.s].ce += 1; nodes[e.t].ca += 1; });
    var built = layered(nodes, edges);
    built.rootId = map[rootId];
    if (order.length > FOCUS_NODES) built.capped = { shown: shown.length - 1, total: order.length - 1 };
    return built;
  }

  // --- the page ----------------------------------------------------------------

  function index() {
    byId = {};
    outMap = {};
    inMap = {};
    badAdj = {};
    view.nodes.forEach(function (n) {
      byId[n.id] = n;
      outMap[n.id] = [];
      inMap[n.id] = [];
      badAdj[n.id] = {};
    });
    view.adj = {};
    view.edges.forEach(function (e, at) {
      outMap[e.s].push(at);
      inMap[e.t].push(at);
      (view.adj[e.s] || (view.adj[e.s] = [])).push(e.t);
      (view.adj[e.t] || (view.adj[e.t] = [])).push(e.s);
      if (e.bad) { badAdj[e.s][e.t] = 1; badAdj[e.t][e.s] = 1; }
    });
  }

  function pathOfEdge(e, at) {
    var a = byId[e.s], b = byId[e.t];
    if (!a || !b) return '';
    if (view.route === 'centers') {
      return 'M ' + (a.x + a.w / 2) + ' ' + (a.y + a.h / 2) + ' L ' + (b.x + b.w / 2) + ' ' + (b.y + b.h / 2);
    }
    var x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
    if (x2 <= x1) {
      var dy = 28 + (at % 6) * 11;
      return 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + 70) + ' ' + (y1 + dy) + ', ' + (x2 - 70) + ' ' + (y2 + dy) + ', ' + x2 + ' ' + y2;
    }
    var mx = (x1 + x2) / 2;
    return 'M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ', ' + mx + ' ' + y2 + ', ' + x2 + ' ' + y2;
  }

  function mount() {
    while (vp.firstChild) vp.removeChild(vp.firstChild);
    nodeEls = [];
    edgeEls = [];
    index();

    // A page with thousands of blocks cannot afford a CSS transition on every one of
    // them: a hover would animate ten thousand layers. The fade stays for the small
    // levels, where it is the pilot's, and is switched off where it would freeze the
    // tab. Arrows go with it - at that zoom a marker is a speck.
    var bulk = view.bulk === true;
    vp.classList.toggle('bulk', bulk);
    canvasMode = bulk;
    svg.style.display = bulk ? 'none' : '';
    cv.hidden = !bulk;
    hoverNode = null;
    if (bulk) {
      resizeCanvas();
      drawCanvas();
      return;
    }

    var gHull = el('g', {}, vp);
    (view.hulls || []).forEach(function (h) {
      el('circle', { class: 'hull', cx: h.x, cy: h.y, r: h.r }, gHull);
      var t = el('text', { class: 'hullname', x: h.x, y: h.y - h.r - 8 }, gHull);
      t.textContent = h.label;
    });
    (view.cutLinks || []).forEach(function (e) {
      el('path', { class: 'cut', d: pathOfEdge(e, 0) }, gHull);
    });
    (view.cutLabels || []).forEach(function (l) {
      var t = el('text', { class: 'cutname', x: l.x, y: l.y }, gHull);
      t.textContent = l.text;
    });

    var gEdges = el('g', {}, vp);
    view.edges.forEach(function (e, at) {
      var back = view.route === 'ports' && byId[e.t].x <= byId[e.s].x + byId[e.s].w;
      var cls = 'edge' + (back ? ' back' : '') + (e.bad ? ' bad' : '');
      var attrs = { d: pathOfEdge(e, at), class: cls };
      if (!bulk) attrs['marker-end'] = 'url(#' + (e.bad ? 'arb' : 'ar') + ')';
      edgeEls.push(el('path', attrs, gEdges));
    });

    var gNodes = el('g', {}, vp);
    view.nodes.forEach(function (n) {
      var attrs = { class: 'node', 'data-id': n.id, transform: 'translate(' + n.x + ',' + n.y + ')' };
      // The folder key a level node stands for, so a fold can be read off the page.
      if (n.key !== undefined) attrs['data-key'] = n.key;
      var g = el('g', attrs, gNodes);
      el('rect', { width: n.w, height: n.h, rx: 6, fill: n.color + '2b', stroke: n.color }, g);
      var text = el('text', {
        x: n.w / 2, y: view.mode === 'dots' ? n.h + 12 : n.h / 2,
        'text-anchor': 'middle', class: view.mode === 'dots' ? 't' : '',
      }, g);
      text.textContent = view.mode === 'dots' ? truncate(n.label, 260) : truncate(n.label, n.w);
      if (n.cyc) el('circle', { class: 'dot', cx: n.w - 6, cy: 6, r: 3.4, fill: C.bad }, g);
      g.addEventListener('pointerenter', function (ev) { hover(n, ev); });
      g.addEventListener('pointermove', function (ev) { moveTip(ev); });
      g.addEventListener('pointerleave', function () { if (selected === null) clearHi(); tip.style.opacity = 0; });
      g.addEventListener('click', function (ev) { ev.stopPropagation(); choose(n); });
      nodeEls.push(g);
    });
  }

  // --- the whole-repository level, on canvas ------------------------------------
  //
  // Three thousand blocks in the DOM cannot fade on hover: every pointer move would
  // restyle ten thousand elements. This one level keeps the pilot's colours, its red
  // dot, its dim-everything-else reading and its tooltip, and paints instead of
  // restyling, so the pointer stays at frame rate. Every other level - forty, ninety,
  // a hundred and twenty blocks - is the pilot's SVG, unchanged.

  var cv = document.getElementById('gl');
  var ctx = cv.getContext('2d');
  var canvasMode = false, dpr = 1, hoverNode = null;

  function resizeCanvas() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(1, Math.round((cv.clientWidth || 1) * dpr));
    cv.height = Math.max(1, Math.round((cv.clientHeight || 1) * dpr));
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawCanvas() {
    if (!canvasMode || !view) return;
    var w = cv.clientWidth || 1, h = cv.clientHeight || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * tx, dpr * ty);

    var hi = selected !== null ? selected : (hoverNode ? hoverNode.id : null);
    var keep = hi === null ? null : neighboursOf(hi);
    var s = 1 / sc;
    var fadeNonBad = onlyBad && hi === null;

    var quiet = [], plain = [], bad = [], hotOut = [], hotIn = [], hotBad = [];
    view.edges.forEach(function (e) {
      var a = byId[e.s], b = byId[e.t];
      if (!a || !b) return;
      if (fadeNonBad) { if (e.bad) bad.push(e); else quiet.push(e); return; }
      if (hi === null) { (e.bad ? bad : plain).push(e); return; }
      if (e.s !== hi && e.t !== hi) { quiet.push(e); return; }
      if (e.bad) hotBad.push(e);
      else if (e.s === hi) hotOut.push(e);
      else hotIn.push(e);
    });

    function stroke(list, colour, width, dash) {
      if (!list.length) return;
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      for (var k = 0; k < list.length; k += 1) {
        var a = byId[list[k].s], b = byId[list[k].t];
        ctx.moveTo(a.x + a.w / 2, a.y + a.h / 2);
        ctx.lineTo(b.x + b.w / 2, b.y + b.h / 2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.globalAlpha = 0.05;
    stroke(quiet, C.edge, 1 * s, null);
    ctx.globalAlpha = 1;
    stroke(plain, 'rgba(125,133,144,.32)', 1.1 * s, null);
    stroke(bad, 'rgba(248,81,73,.75)', 1.7 * s, [6 * s, 4 * s]);
    stroke(hotOut, C.in, 2.1 * s, null);
    stroke(hotIn, C.out, 2.1 * s, null);
    stroke(hotBad, C.bad, 2.4 * s, [7 * s, 4 * s]);

    var labels = sc >= 1.1;
    if (labels) ctx.font = (10.5 * s) + 'px -apple-system,"Segoe UI",Roboto,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var taken = [];

    view.nodes.forEach(function (n) {
      var lit = keep === null ? !fadeNonBad || Object.keys(badAdj[n.id] || {}).length > 0 : !!keep[n.id];
      var shown = lit && (query === '' || String(n.path).toLowerCase().indexOf(query) >= 0);
      var ringed = keep !== null && keep[n.id];
      ctx.globalAlpha = shown ? 1 : 0.05;
      roundRect(n.x, n.y, n.w, n.h, Math.min(2, n.w / 2));
      ctx.fillStyle = n.color + '2b';
      ctx.fill();
      ctx.strokeStyle = ringed ? '#fff' : n.color;
      ctx.lineWidth = (ringed ? 2 : 1.2) * s;
      ctx.stroke();
      if (n.cyc) {
        ctx.beginPath();
        ctx.arc(n.x + n.w - 3 * s, n.y + 3 * s, Math.min(2.4 * s, n.w * 0.3), 0, Math.PI * 2);
        ctx.fillStyle = C.bad;
        ctx.fill();
      }
      if (labels && shown) {
        var tw = ctx.measureText(n.label).width, th = 11 * s;
        var box = { a: n.x + n.w / 2 - tw / 2, b: n.y + n.h + 3 * s, c: n.x + n.w / 2 + tw / 2, d: n.y + n.h + 3 * s + th };
        var clash = false;
        for (var q = 0; q < taken.length; q += 1) {
          var o = taken[q];
          if (box.a < o.c && box.c > o.a && box.b < o.d && box.d > o.b) { clash = true; break; }
        }
        if (!clash) {
          taken.push(box);
          ctx.fillStyle = C.mut;
          ctx.fillText(n.label, n.x + n.w / 2, box.b + th / 2);
        }
      }
      ctx.globalAlpha = 1;
    });
  }

  function pickCanvas(px, py) {
    var wx = (px - tx) / sc, wy = (py - ty) / sc;
    var best = null, bestD = Infinity;
    for (var i = 0; i < view.nodes.length; i += 1) {
      var n = view.nodes[i];
      var hw = Math.max(n.w / 2, 6 / sc), hh = Math.max(n.h / 2, 6 / sc);
      var dx = Math.abs(n.x + n.w / 2 - wx), dy = Math.abs(n.y + n.h / 2 - wy);
      if (dx > hw || dy > hh) continue;
      if (dx + dy < bestD) { best = n; bestD = dx + dy; }
    }
    return best;
  }

  var MARKERS = false;
  function markers() {
    if (MARKERS) return;
    MARKERS = true;
    [['ar', C.edge], ['arb', C.bad]].forEach(function (pair) {
      var m = el('marker', { id: pair[0], viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
      el('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: pair[1] }, m);
    });
  }

  function apply() {
    if (canvasMode) { drawCanvas(); return; }
    vp.setAttribute('transform', 'translate(' + tx + ',' + ty + ') scale(' + sc + ')');
    vp.classList.toggle('deep', !!(view && view.mode === 'dots' && sc >= 1.1));
    // A name that would land under five and a half pixels is a smear, not a label: it
    // is drawn or it is not, exactly as on the wide screen.
    vp.classList.toggle('tiny', sc * 11 < 5.5);
  }

  function fit() {
    var r = stage.getBoundingClientRect();
    var w = view.w || 1, h = view.h || 1;
    // The sidebar covers the right of the stage, so the picture fits what is visible.
    var usable = panel.classList.contains('open') ? Math.max(160, r.width - Math.min(370, r.width * 0.9)) : r.width;
    sc = Math.min(usable / w, r.height / h) * 0.94;
    tx = (usable - w * sc) / 2;
    ty = (r.height - h * sc) / 2;
    apply();
  }

  function centerOn(n) {
    var r = stage.getBoundingClientRect();
    tx = r.width / 2 - (n.x + n.w / 2) * sc;
    ty = r.height / 2 - (n.y + n.h / 2) * sc;
    apply();
  }

  function clearHi() {
    if (canvasMode) { drawCanvas(); return; }
    edgeEls.forEach(function (p) { p.classList.remove('hot', 'hl', 'out', 'in', 'dim'); });
    nodeEls.forEach(function (g) { g.classList.remove('on', 'dim'); });
  }

  function neighboursOf(id) {
    var keep = {};
    keep[id] = true;
    (view.adj[id] || []).forEach(function (other) { keep[other] = true; });
    return keep;
  }

  function paint(id) {
    if (canvasMode) { drawCanvas(); return; }
    clearHi();
    var keep = neighboursOf(id);
    nodeEls.forEach(function (g) {
      var gid = +g.dataset.id;
      if (keep[gid]) g.classList.add('on');
      else g.classList.add('dim');
    });
    edgeEls.forEach(function (p, at) {
      var e = view.edges[at];
      if (e.s === id) p.classList.add('hot', 'out');
      else if (e.t === id) p.classList.add('hot', 'in');
      else p.classList.add('dim');
    });
  }

  function hoverWith(n, ev) {
    var outs = 0, ins = 0;
    (outMap[n.id] || []).forEach(function (at) { if (view.edges[at].bad && badAdj[n.id][view.edges[at].t]) outs += 1; });
    (inMap[n.id] || []).forEach(function (at) { if (view.edges[at].bad && badAdj[n.id][view.edges[at].s]) ins += 1; });
    tip.textContent = '';
    var b = document.createElement('b');
    b.textContent = n.label;
    tip.appendChild(b);
    tip.appendChild(document.createElement('br'));
    var p = document.createElement('span');
    p.style.color = C.mut;
    p.textContent = n.path;
    tip.appendChild(p);
    tip.appendChild(document.createElement('br'));
    tip.appendChild(document.createTextNode('import: ' + (outMap[n.id] || []).length + ' \\u00b7 export: ' + (inMap[n.id] || []).length));
    if (n.cyc) {
      tip.appendChild(document.createElement('br'));
      var bad = document.createElement('span');
      bad.className = 'bad';
      bad.textContent = 'in a cycle: ' + outs + ' import / ' + ins + ' export';
      tip.appendChild(bad);
    }
    moveTip(ev);
  }

  function hover(n, ev) {
    if (selected !== null) return;
    paint(n.id);
    hoverWith(n, ev);
  }

  function moveTip(ev) {
    var r = stage.getBoundingClientRect();
    var x = ev.clientX - r.left + 16, y = ev.clientY - r.top + 16;
    if (x + 420 > r.width) x = ev.clientX - r.left - 420;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
    tip.style.opacity = 1;
  }

  function fillList(box, ids, fromId) {
    box.textContent = '';
    if (!ids.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '\\u2014';
      box.appendChild(empty);
      return;
    }
    var seen = {};
    ids.forEach(function (id) {
      if (seen[id]) return;
      seen[id] = true;
      var other = byId[id];
      var bad = badAdj[fromId] && badAdj[fromId][id];
      var item = document.createElement('div');
      item.className = 'it' + (bad ? ' badp' : '');
      var name = document.createElement('span');
      name.textContent = (bad ? '\\u27f2 ' : '') + other.label;
      var d = document.createElement('span');
      d.className = 'd';
      d.textContent = bad ? 'in a cycle' : '';
      item.appendChild(name);
      item.appendChild(d);
      item.onclick = function () { select(id, true); };
      box.appendChild(item);
    });
  }

  function select(id, centre) {
    selected = id;
    var n = byId[id];
    if (!n) return;
    paint(id);
    document.getElementById('ptitle').textContent = n.label;
    document.getElementById('ppath').textContent = n.path;
    document.getElementById('pce').textContent = (outMap[id] || []).length;
    document.getElementById('pca').textContent = (inMap[id] || []).length;
    fillList(document.getElementById('pout'), (outMap[id] || []).map(function (at) { return view.edges[at].t; }), id);
    fillList(document.getElementById('pin'), (inMap[id] || []).map(function (at) { return view.edges[at].s; }), id);
    var more = document.getElementById('pmore');
    more.textContent = '';
    if (view.mode === 'blocks') {
      var dl = document.createElement('dl');
      addRow(dl, 'files', fmtInt(n.files || 0));
      addRow(dl, 'in a cycle', fmtInt(n.cyc || 0));
      more.appendChild(dl);
    } else {
      var row = FILES[n.path ? FILES.findIndex(function (f) { return f[I.path] === n.path; }) : n.id];
      if (row) {
        var metrics = document.createElement('dl');
        addRow(metrics, 'score', fmt(row[I.score]));
        addRow(metrics, 'loc', fmt(row[I.loc]));
        addRow(metrics, 'rloc', fmt(row[I.rloc]));
        addRow(metrics, 'dup_lines', fmt(row[I.dup_lines]));
        addRow(metrics, 'complexity', fmt(row[I.complexity]));
        addRow(metrics, 'logic_complexity', fmt(row[I.logic_complexity]));
        addRow(metrics, 'long_method', fmt(row[I.long_method]));
        addRow(metrics, 'max_cx_per_fn', fmt(row[I.max_cx_per_fn]));
        more.appendChild(metrics);
      }
    }
    if (view.capped) {
      var note = document.createElement('div');
      note.className = 'hint';
      note.textContent = 'focus: ' + fmtInt(view.capped.shown) + ' of ' + fmtInt(view.capped.total) + ' neighbours shown';
      more.appendChild(note);
    }
    panel.classList.add('open');
    tip.style.opacity = 0;
    if (centre) centerOn(n);
  }

  function addRow(dl, key, value) {
    var dt = document.createElement('dt');
    dt.textContent = key;
    var dd = document.createElement('dd');
    dd.textContent = value;
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  function applyOnlyBad() {
    if (!onlyBad) { if (selected !== null) paint(selected); else clearHi(); return; }
    clearHi();
    nodeEls.forEach(function (g) {
      var id = +g.dataset.id;
      if (Object.keys(badAdj[id] || {}).length > 0) g.classList.add('on');
      else g.classList.add('dim');
    });
    edgeEls.forEach(function (p, at) { if (view.edges[at].bad) p.classList.add('hl'); else p.classList.add('dim'); });
  }

  // Each view says what it is and what it holds, in the pilot's own words.
  function caption() {
    var nodes = view.nodes.length;
    var links = view.edges.length;
    var bad = 0;
    view.edges.forEach(function (e) { if (e.bad) bad += 1; });
    var tail = fmtInt(nodes) + (view.mode === 'dots' ? ' files' : ' nodes') + ' \\u00b7 ' + fmtInt(links) + ' links' + (bad ? ' \\u00b7 ' + fmtInt(bad) + ' problematic' : '');
    if (focus && focus.module) return 'one module whole: its own files and the links among them \\u00b7 ' + tail;
    if (focus) return 'the neighbourhood of a node at depth 2, imports and importers \\u00b7 ' + tail;
    if (level === 'cycles') return 'each cycle as its own ring, with the cuts that would break it \\u00b7 ' + fmtInt(GROUPS.length) + ' cycles';
    if (level === 'areas') return 'the top-level folders; a red dot means the folder holds files in a cycle \\u00b7 ' + tail;
    if (level === 'modules') return 'one folder per module; a red dashed link means an import between modules closes a cycle \\u00b7 ' + tail;
    if (level === 'modfiles') return 'the whole module layer; every import between module files, the problematic ones red \\u00b7 ' + tail;
    if (level === 'tangle') return 'only the modules that sit in a cycle; red dashed is the link that closes it \\u00b7 ' + tail;
    return 'every import edge in the repository \\u00b7 ' + tail;
  }

  function note() {
    noteEl.textContent = focus
      ? 'hover a node to light its links \\u00b7 green is import, amber is export \\u00b7 back returns to the view'
      : level === 'cycles'
        ? 'drag to pan, wheel to zoom \\u00b7 a click opens the neighbourhood of a node'
        : 'hover a node to light its links and fade the rest \\u00b7 click opens it, red dashed is a link in a cycle';
    captionEl.textContent = caption();
    // The caption gives way to the tools on a narrow header, and then the title says
    // what the ellipsis hides.
    captionEl.title = captionEl.textContent;
  }

  // Back to a base view, or into a drill: the module whole, or the neighbourhood.
  function enter(built, state) {
    focus = state;
    view = built;
    mount();
    backEl.hidden = false;
    blankEl.hidden = true;
    fit();
    note();
    if (built.rootId !== undefined) select(built.rootId, false);
  }

  function show(name) {
    if (reportEl && !reportEl.hidden) {
      reportEl.hidden = true;
      stage.hidden = false;
      reportTab.setAttribute('aria-selected', 'false');
    }
    level = name;
    focus = null;
    selected = null;
    backEl.hidden = true;
    panel.classList.remove('open');
    tip.style.opacity = 0;
    view = levelOf(name);
    mount();
    tabs.forEach(function (tab) { tab.setAttribute('aria-selected', String(tab.getAttribute('data-view') === name)); });
    blankEl.hidden = !(name === 'cycles' && view.hulls.length === 0);
    query = '';
    searchEl.value = '';
    fit();
    if (onlyBad) applyOnlyBad(); else clearHi();
    note();
  }

  function choose(n) {
    if (focus) { select(n.id, false); return; }
    // The pilot's module page: a module folder opens whole, its own files and their
    // links. A file opens the neighbourhood the pilot's focus page drew.
    if (level === 'modules' && n.key) {
      var whole = moduleLevel(n.key);
      if (whole) { enter(whole, { level: level, module: n.key }); return; }
    }
    var built = focusOf(view, n.id);
    if (built) { enter(built, { level: level, node: n }); return; }
    select(n.id, false);
  }

  // --- the pilot's stage: drag, wheel, search, buttons -------------------------

  var dragging = false, sx = 0, sy = 0, otx = 0, oty = 0, moved = 0;

  stage.addEventListener('pointerdown', function (ev) {
    if (ev.target.closest && ev.target.closest('.node')) return;
    dragging = true;
    moved = 0;
    stage.classList.add('dragging');
    sx = ev.clientX; sy = ev.clientY; otx = tx; oty = ty;
    stage.setPointerCapture(ev.pointerId);
  });
  stage.addEventListener('pointermove', function (ev) {
    if (canvasMode) {
      var box = cv.getBoundingClientRect();
      var under = pickCanvas(ev.clientX - box.left, ev.clientY - box.top);
      if (under) hoverWith(under, ev); else tip.style.opacity = 0;
      if (under !== hoverNode) { hoverNode = under; if (!dragging) drawCanvas(); }
      else if (under) { moveTip(ev); }
    }
    if (!dragging) return;
    moved = Math.max(moved, Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy));
    tx = otx + ev.clientX - sx;
    ty = oty + ev.clientY - sy;
    apply();
  });
  stage.addEventListener('pointerup', function (ev) {
    var wasDrag = moved > 4;
    dragging = false;
    stage.classList.remove('dragging');
    if (!canvasMode || wasDrag || !view) return;
    var box = cv.getBoundingClientRect();
    var n = pickCanvas(ev.clientX - box.left, ev.clientY - box.top);
    if (!n) {
      selected = null;
      panel.classList.remove('open');
      drawCanvas();
      return;
    }
    choose(n);
  });
  stage.addEventListener('pointerleave', function () {
    if (!canvasMode) return;
    hoverNode = null;
    tip.style.opacity = 0;
    drawCanvas();
  });
  stage.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    var r = stage.getBoundingClientRect();
    var mx = ev.clientX - r.left, my = ev.clientY - r.top;
    var k = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    var next = Math.max(0.05, Math.min(6, sc * k));
    tx = mx - (mx - tx) * (next / sc);
    ty = my - (my - ty) * (next / sc);
    sc = next;
    apply();
  }, { passive: false });

  document.getElementById('fit').onclick = function () { fit(); };

  document.getElementById('reset').onclick = function () {
    selected = null;
    onlyBad = false;
    onlyBadEl.classList.remove('on');
    panel.classList.remove('open');
    query = '';
    searchEl.value = '';
    clearHi();
    fit();
  };

  onlyBadEl.onclick = function (ev) {
    onlyBad = !onlyBad;
    ev.currentTarget.classList.toggle('on', onlyBad);
    selected = null;
    panel.classList.remove('open');
    applyOnlyBad();
  };

  backEl.onclick = function () { if (focus) show(focus.level); };

  svg.addEventListener('click', function () {
    selected = null;
    panel.classList.remove('open');
    if (onlyBad) applyOnlyBad(); else clearHi();
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (panel.classList.contains('open')) {
      selected = null;
      panel.classList.remove('open');
      if (onlyBad) applyOnlyBad(); else clearHi();
    } else if (focus) {
      show(focus.level);
    }
  });

  searchEl.addEventListener('input', function (ev) {
    query = ev.target.value.trim().toLowerCase();
    if (canvasMode) { drawCanvas(); return; }
    if (!query) { if (onlyBad) applyOnlyBad(); else if (selected !== null) paint(selected); else clearHi(); return; }
    nodeEls.forEach(function (g) {
      var n = byId[+g.dataset.id];
      g.classList.toggle('dim', !(String(n.path).toLowerCase().indexOf(query) >= 0 || n.label.toLowerCase().indexOf(query) >= 0));
    });
  });

  searchEl.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' || !query) return;
    for (var i = 0; i < view.nodes.length; i += 1) {
      var n = view.nodes[i];
      if (String(n.path).toLowerCase().indexOf(query) >= 0 || n.label.toLowerCase().indexOf(query) >= 0) {
        select(n.id, true);
        return;
      }
    }
  });

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () { show(tab.getAttribute('data-view')); });
  });

  // The report is the other half of the same page: the tables behind the picture. Its
  // markup waits in a template, so a 3 000-row table is not 25 000 live elements in the
  // document the graph draws into; it is built the first time the tab is opened.
  var reportTab = document.getElementById('reportTab');
  var reportEl = document.getElementById('report');
  var reportSrc = document.getElementById('report-src');
  reportTab.addEventListener('click', function () {
    if (reportSrc && !reportEl.firstChild) reportEl.appendChild(reportSrc.content.cloneNode(true));
    var on = reportEl.hidden;
    reportEl.hidden = !on;
    stage.hidden = on;
    reportTab.setAttribute('aria-selected', String(on));
    if (!on) show(level);
  });

  window.addEventListener('resize', function () {
    if (!view) return;
    if (canvasMode) resizeCanvas();
    fit();
  });

  markers();
  show('cycles');
})();
</script>
</body>
</html>
`;
}

export default render;

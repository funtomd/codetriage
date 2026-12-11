// The graph page: the import graph of one slice as one self-contained document.
// Like html.js it is a pure function of the slice - no clock, no machine path, no
// external reference - and the data is embedded once, as JSON, so the page works
// offline and two renders of one slice are byte-identical.
//
// Three views read that one payload: cycles (the groups of slice.cycles with the
// edges the outside pulls on them, and the cuts that would break them), folders
// (the same files aggregated by directory) and all modules (the full edge set).

import { externalImporterCounts } from '../core/graph.js';
import { rank } from '../core/rank.js';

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

// The one payload the page renders from: files in path order (a node is an index
// into that list), edges and groups as index pairs. A pair that names a path the
// slice does not carry is dropped rather than drawn as a node with no row.
function payload(slice) {
  const ranked = rank(slice);
  const scoreOf = new Map(ranked.files.map((file) => [file.path, file.score]));
  const rows = [...(slice.files ?? [])].sort((a, b) => comparePaths(a.path, b.path));
  const index = new Map(rows.map((file, at) => [file.path, at]));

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
  for (const edge of slice.edges ?? []) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const from = index.get(edge[0]);
    const to = index.get(edge[1]);
    if (from === undefined || to === undefined) continue;
    edges.push([from, to]);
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

  return { fields: FIELDS, files, edges, groups };
}

export function render(slice) {
  const data = payload(slice);
  const cycles = (slice.cycles ?? []).length;
  const counts = `${fmtInt(data.files.length)} files, ${fmtInt(data.edges.length)} import edges, ${fmtInt(cycles)} cycles`;
  // `<` is escaped so no path or warning can close the block early; JSON.parse
  // reads the escape back unchanged.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>codetriage graph</title>
<style>
:root{--ink:#16181d;--ink-2:#5b6472;--line:#e2e5e9;--surface:#fff;--bg:#f6f7f8;--accent:#2563eb;--cut:#c2560f}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:1rem/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
header{display:flex;align-items:baseline;gap:1.1rem;flex-wrap:wrap;padding:.7rem 1.1rem;background:var(--surface);border-bottom:1px solid var(--line)}
h1{margin:0;font-size:1.5rem;font-weight:600;letter-spacing:.01em}
.counts{margin:0;color:var(--ink-2);font-size:.75rem;font-variant-numeric:tabular-nums}
.views{display:flex;gap:.15rem;margin-left:auto;padding:.2rem;background:#eef0f3;border-radius:.5rem}
.views button{border:0;background:transparent;padding:.32rem .72rem;border-radius:.35rem;font:inherit;font-size:.75rem;color:#3d4552;cursor:pointer}
.views button[aria-selected="true"]{background:var(--surface);color:var(--ink);font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.14)}
.views button:focus-visible,.reset:focus-visible,.close:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.reset{border:1px solid #d5dae1;background:var(--surface);border-radius:.4rem;padding:.32rem .7rem;font:inherit;font-size:.75rem;color:#3d4552;cursor:pointer}
main{position:relative;flex:1;min-height:0;overflow:hidden}
canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}
canvas.dragging{cursor:grabbing}
.hint{position:absolute;left:1rem;bottom:.85rem;margin:0;font-size:.75rem;color:#6b7482;pointer-events:none}
.empty{position:absolute;inset:0;display:grid;place-content:center;gap:.3rem;text-align:center;color:var(--ink-2);pointer-events:none}
.empty[hidden]{display:none}
.empty strong{font-size:1rem;color:var(--ink);font-weight:600}
#panel{position:absolute;top:.75rem;right:.75rem;width:21rem;max-height:calc(100% - 1.5rem);overflow:auto;padding:1rem 1.1rem;background:var(--surface);border:1px solid var(--line);border-radius:.6rem;box-shadow:0 1px 2px rgba(16,24,40,.07);opacity:0;transform:translateY(6px);transition:opacity 160ms cubic-bezier(.23,1,.32,1),transform 160ms cubic-bezier(.23,1,.32,1)}
#panel[hidden]{display:none}
#panel.open{opacity:1;transform:none}
.path{margin:0 2rem 0 0;font-weight:600;font-size:1rem;word-break:break-all;line-height:1.35}
.close{position:absolute;top:.5rem;right:.6rem;border:0;background:transparent;font-size:1rem;line-height:1;padding:.3rem .4rem;color:#6b7482;cursor:pointer;border-radius:.3rem}
dl{display:grid;grid-template-columns:auto 1fr;gap:.28rem 1rem;margin:.85rem 0 0;font-size:.75rem}
dt{color:var(--ink-2)}
dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.note{margin:.7rem 0 0;font-size:.75rem;color:var(--ink-2)}
@media (max-width:640px){
  header{gap:.55rem;padding:.55rem .8rem}
  h1{font-size:1.5rem}
  .views{order:3;width:100%;margin-left:0}
  .views button{flex:1}
  #panel{left:.5rem;right:.5rem;top:auto;bottom:.5rem;width:auto;max-height:58%}
  .hint{display:none}
}
@media (prefers-reduced-motion:reduce){#panel{transition:none}}
</style>
</head>
<body>
<header>
  <h1>codetriage graph</h1>
  <p class="counts">${esc(counts)}</p>
  <div class="views" role="tablist" aria-label="graph view">
    <button type="button" role="tab" data-view="cycles" aria-selected="true">Cycles</button>
    <button type="button" role="tab" data-view="folders" aria-selected="false">Folders</button>
    <button type="button" role="tab" data-view="all" aria-selected="false">All modules</button>
  </div>
  <button type="button" class="reset" id="reset">Reset view</button>
</header>
<main>
  <canvas id="graph" aria-label="Import graph. Click a node for the metrics of that file."></canvas>
  <p class="hint" id="hint"></p>
  <div class="empty" id="empty" hidden><strong>No import cycles in this slice</strong><span>Folders and all modules are still there.</span></div>
  <aside id="panel" hidden aria-label="Selected node"></aside>
</main>
<script type="application/json" id="data">${json}</script>
<script>
(function () {
  'use strict';

  var DATA = JSON.parse(document.getElementById('data').textContent);
  var FILES = DATA.files, EDGES = DATA.edges, GROUPS = DATA.groups;
  var I = {};
  DATA.fields.forEach(function (f, n) { I[f] = n; });

  var canvas = document.getElementById('graph');
  var ctx = canvas.getContext('2d');
  var panel = document.getElementById('panel');
  var hintEl = document.getElementById('hint');
  var emptyEl = document.getElementById('empty');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));

  var C = {
    bg: '#f6f7f8', edge: 'rgba(110,124,142,.32)', cut: '#c2560f', cutText: '#9a4409',
    node: '#8e9daf', hot: '#2563eb', ext: '#a7b1be', hull: 'rgba(37,99,235,.09)',
    hullLine: 'rgba(37,99,235,.32)', label: '#3b4452', halo: 'rgba(246,247,248,.92)'
  };

  var views = {}, view = null, cam = { k: 1, x: 0, y: 0 };
  var selected = null, hover = null, dpr = 1, touched = false;

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function fmtInt(n) { return String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ' '); }
  function fmt(v) { return v === null || v === undefined ? '-' : (typeof v === 'number' ? fmtInt(Math.round(v * 1000) / 1000) : String(v)); }
  function dirOf(p) { var k = p.lastIndexOf('/'); return k < 0 ? '.' : p.slice(0, k); }
  function baseOf(p) { var k = p.lastIndexOf('/'); return k < 0 ? p : p.slice(k + 1); }
  function shortName(t) { return t.length > 26 ? t.slice(0, 12) + '\\u2026' + t.slice(-12) : t; }
  function rlocOf(i) { return num(FILES[i][I.rloc]); }
  function radiusFor(i, scale) {
    var f = scale || 1;
    return Math.min(13 * f, (3.4 + Math.sqrt(rlocOf(i)) * 0.42) * f);
  }
  function inCycle(i) { return FILES[i][I.in_cycle] === true; }
  function pathOf(i) { return FILES[i][I.path]; }

  // Fixed-seed generator: the layout is recomputed on every reload, and one seed
  // keeps a reload looking like the last one.
  function prng(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // A sparse spring layout: local repulsion read from a grid, spring attraction
  // along every edge, light gravity. Fixed iteration count, so one seed produces
  // one picture. O(n) per iteration, not O(n^2).
  function layout(nodes, links, iterations, rest) {
    var n = nodes.length;
    if (n < 2) return;
    var cell = 100, i, j, k, t, l, p;
    for (t = 0; t < iterations; t += 1) {
      var alpha = 1 - t / iterations;
      var grid = {};
      for (i = 0; i < n; i += 1) {
        var key = Math.floor(nodes[i].x / cell) + ',' + Math.floor(nodes[i].y / cell);
        (grid[key] || (grid[key] = [])).push(i);
      }
      var dx = new Float64Array(n), dy = new Float64Array(n);
      for (i = 0; i < n; i += 1) {
        var a = nodes[i];
        var gx = Math.floor(a.x / cell), gy = Math.floor(a.y / cell);
        for (var ox = -1; ox <= 1; ox += 1) {
          for (var oy = -1; oy <= 1; oy += 1) {
            var bucket = grid[(gx + ox) + ',' + (gy + oy)];
            if (!bucket) continue;
            for (k = 0; k < bucket.length; k += 1) {
              j = bucket[k];
              if (j <= i) continue;
              var b = nodes[j];
              var ex = a.x - b.x, ey = a.y - b.y;
              var d2 = ex * ex + ey * ey;
              if (d2 < 0.01) { ex = 0.9; ey = 0.9; d2 = 1.62; }
              var d = Math.sqrt(d2);
              var push = (a.r + b.r + 12) * (a.r + b.r + 12) / d * 0.5;
              var ux = ex / d, uy = ey / d;
              dx[i] += ux * push; dy[i] += uy * push;
              dx[j] -= ux * push; dy[j] -= uy * push;
            }
          }
        }
      }
      for (l = 0; l < links.length; l += 1) {
        var s = nodes[links[l][0]], e = nodes[links[l][1]];
        if (!s || !e || s === e) continue;
        var vx = e.x - s.x, vy = e.y - s.y;
        var len = Math.sqrt(vx * vx + vy * vy) || 0.01;
        var pull = (len - rest) * 0.07;
        var nx = vx / len, ny = vy / len;
        dx[links[l][0]] += nx * pull; dy[links[l][0]] += ny * pull;
        dx[links[l][1]] -= nx * pull; dy[links[l][1]] -= ny * pull;
      }
      for (p = 0; p < n; p += 1) {
        var q = nodes[p];
        dx[p] -= q.x * 0.006; dy[p] -= q.y * 0.006;
        var step = Math.sqrt(dx[p] * dx[p] + dy[p] * dy[p]) || 0.01;
        var cap = 26 * alpha + 2;
        if (step > cap) { dx[p] *= cap / step; dy[p] *= cap / step; }
        q.x += dx[p] * alpha; q.y += dy[p] * alpha;
      }
    }
  }

  // Shift a laid-out set into positive coordinates and report its size, so the
  // camera can fit it without knowing which builder produced it.
  function frame(built, pad) {
    var nodes = built.nodes;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, i;
    for (i = 0; i < nodes.length; i += 1) {
      var n = nodes[i];
      minX = Math.min(minX, n.x - n.r); minY = Math.min(minY, n.y - n.r);
      maxX = Math.max(maxX, n.x + n.r); maxY = Math.max(maxY, n.y + n.r);
    }
    if (!nodes.length) return { w: 1, h: 1 };
    if (!isFinite(minX)) { minX = minY = 0; maxX = maxY = 1; }
    var dx = pad - minX, dy = pad - minY;
    for (i = 0; i < nodes.length; i += 1) { nodes[i].x += dx; nodes[i].y += dy; }
    (built.hulls || []).forEach(function (hull) { hull.x += dx; hull.y += dy; });
    (built.cutLabels || []).forEach(function (label) { label.x += dx; label.y += dy; });
    return { w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  }

  function buildCycles(width) {
    var order = GROUPS.map(function (g, at) { return { g: g, at: at, n: g.members.length }; })
      .sort(function (a, b) { return b.n - a.n || a.at - b.at; });
    var nodes = [], links = [], cutLinks = [], cutLabels = [], hulls = [];
    var WIDTH = width, gap = 90, x = 0, y = 0, rowH = 0, c;
    var where = {};
    for (c = 0; c < order.length; c += 1) {
      var g = order[c].g;
      g.members.forEach(function (m) { where[m] = c; });
    }
    // Externals per group, from the full edge set: an edge that lands on a member
    // and starts outside is exactly what a tangle pulls on.
    var outside = {};
    for (c = 0; c < EDGES.length; c += 1) {
      var from = EDGES[c][0], to = EDGES[c][1];
      var home = where[to];
      if (home === undefined || where[from] === home) continue;
      var key = home + ':' + from;
      (outside[key] || (outside[key] = { at: home, from: from, to: [] })).to.push(to);
    }

    for (c = 0; c < order.length; c += 1) {
      var item = order[c], n = item.n;
      var R = n < 2 ? 0 : Math.max(32, 16 + 6.2 * Math.sqrt(n * 10));
      var box = 2 * R + 170;
      if (x > 0 && x + box > WIDTH) { x = 0; y += rowH + gap; rowH = 0; }
      var cx = x + box / 2, cy = y + box / 2;
      x += box + gap; rowH = Math.max(rowH, box);

      var cuts = {};
      var cutCount = 0;
      if (item.g.cuts) {
        item.g.cuts.forEach(function (cut) {
          if (cut.edge[0] === null || cut.edge[1] === null) return;
          cuts[cut.edge[0] + ':' + cut.edge[1]] = cut;
          cutCount += 1;
        });
      }

      var first = nodes.length;
      var placed = {};
      item.g.members.forEach(function (m, at) {
        var angle = n < 2 ? 0 : -Math.PI / 2 + (at / n) * Math.PI * 2;
        var node = { i: m, x: cx + Math.cos(angle) * R, y: cy + Math.sin(angle) * R, r: radiusFor(m), kind: 'file' };
        node.label = shortName(baseOf(pathOf(m)));
        node.always = n <= 8;
        placed[m] = node;
        nodes.push(node);
      });

      item.g.edges.forEach(function (edge) {
        var a = placed[edge[0]], b = placed[edge[1]];
        if (!a || !b) return;
        links.push([nodes.indexOf(a), nodes.indexOf(b)]);
      });

      if (item.g.cuts) {
        item.g.cuts.forEach(function (cut) {
          var a = placed[cut.edge[0]], b = placed[cut.edge[1]];
          if (!a || !b || a === b) return;
          cutLinks.push([nodes.indexOf(a), nodes.indexOf(b)]);
        });
        // Every cut is drawn; the best of each distinct effect is also labelled,
        // because a label per cut on a 31-cut tangle is a wall of text.
        var best = item.g.cuts.slice(0, 2);
        var labelled = {};
        best.forEach(function (cut) {
          var a = placed[cut.edge[0]], b = placed[cut.edge[1]];
          if (!a || !b || a === b) return;
          var text = cut.components + ' components, largest ' + cut.largest;
          if (labelled[text]) return;
          labelled[text] = true;
          cutLabels.push({ x: a.x + (b.x - a.x) * 0.68, y: a.y + (b.y - a.y) * 0.68, text: text });
        });
      }

      var ext = 0;
      Object.keys(outside).forEach(function (key) {
        var entry = outside[key];
        if (entry.at !== c) return;
        var target = placed[entry.to[0]];
        if (!target) return;
        var angle = Math.atan2(target.y - cy, target.x - cx) + (ext % 3 - 1) * 0.22;
        var dist = R + 62 + (ext % 2) * 16;
        var node = { i: entry.from, x: cx + Math.cos(angle) * dist, y: cy + Math.sin(angle) * dist, r: 3.6, kind: 'ext' };
        node.label = shortName(baseOf(pathOf(entry.from)));
        nodes.push(node);
        var at = nodes.length - 1;
        entry.to.forEach(function (member) {
          var memberNode = placed[member];
          if (memberNode) links.push([at, nodes.indexOf(memberNode)]);
        });
        ext += 1;
      });

      hulls.push({
        x: cx, y: cy, r: R + 34,
        label: 'cycle ' + (c + 1) + ' \\u00b7 ' + n + (n === 1 ? ' file' : ' files') + (item.g.cuts ? ' \\u00b7 ' + cutCount + ' cuts' : ''),
      });
      if (nodes.length === first) hulls.pop();
    }
    return { nodes: nodes, links: links, cutLinks: cutLinks, cutLabels: cutLabels, hulls: hulls };
  }

  function folderGraph() {
    if (folderGraph.cache) return folderGraph.cache;
    var slots = {}, dirs = [];
    FILES.forEach(function (row, at) {
      var dir = dirOf(row[I.path]);
      var slot = slots[dir];
      if (!slot) {
        slot = slots[dir] = { dir: dir, files: [], rloc: 0, dup: 0, cycles: 0, top: -1, topScore: -1 };
        dirs.push(slot);
      }
      slot.files.push(at);
      slot.rloc += num(row[I.rloc]);
      slot.dup += num(row[I.dup_lines]);
      if (row[I.in_cycle] === true) slot.cycles += 1;
      if (num(row[I.score]) > slot.topScore) { slot.topScore = num(row[I.score]); slot.top = at; }
    });

    var rnd = prng(7), centres = {};
    dirs.forEach(function (slot) {
      var parent = dirOf(slot.dir);
      var centre = centres[parent] || (centres[parent] = { x: (rnd() - 0.5) * 1100, y: (rnd() - 0.5) * 800 });
      slot.x = centre.x + (rnd() - 0.5) * 140;
      slot.y = centre.y + (rnd() - 0.5) * 140;
      slot.r = Math.min(18, 4.5 + Math.sqrt(slot.files.length) * 2.4);
      slot.kind = 'folder';
      slot.label = shortName(slot.dir);
    });

    var seen = {}, links = [];
    dirs.forEach(function (slot, at) { seen[slot.dir] = at; });
    EDGES.forEach(function (edge) {
      var a = seen[dirOf(pathOf(edge[0]))], b = seen[dirOf(pathOf(edge[1]))];
      if (a === undefined || b === undefined || a === b) return;
      links.push([a, b]);
    });
    layout(dirs, links, 320, 64);
    // The ten biggest folders name themselves: at the zoom where seven hundred and
    // fifty labels would be a grey carpet, these are the ones a reader looks for.
    dirs.slice()
      .sort(function (a, b) { return b.files.length - a.files.length || (a.dir < b.dir ? -1 : 1); })
      .slice(0, 10)
      .forEach(function (slot) { slot.always = true; });
    folderGraph.cache = { nodes: dirs, links: links };
    return folderGraph.cache;
  }

  function buildFolders() {
    var base = folderGraph();
    return { nodes: base.nodes, links: base.links };
  }

  // Every file sits in its folder's cluster: the folder layout is the scaffold, so
  // a 3 000-file repository reads as a constellation of modules instead of one grey
  // equilibrium blob. Ordering inside a cluster is the golden angle - no random, no
  // clumps, and the same file is always in the same place.
  function buildAll() {
    var base = folderGraph();
    var dirs = base.nodes, nodes = [], cx = 0, cy = 0, i;
    for (i = 0; i < dirs.length; i += 1) { cx += dirs[i].x; cy += dirs[i].y; }
    cx = dirs.length ? cx / dirs.length : 0;
    cy = dirs.length ? cy / dirs.length : 0;
    var spread = 5;
    for (i = 0; i < dirs.length; i += 1) {
      var slot = dirs[i];
      var sx = cx + (slot.x - cx) * spread, sy = cy + (slot.y - cy) * spread;
      var count = slot.files.length;
      var reach = 5.2 * Math.sqrt(count);
      for (var k = 0; k < count; k += 1) {
        var angle = k * 2.399963;
        var dist = reach * Math.sqrt((k + 0.5) / count);
        var at = slot.files[k];
        nodes[at] = {
          i: at, kind: 'file',
          x: sx + Math.cos(angle) * dist,
          y: sy + Math.sin(angle) * dist,
          r: radiusFor(at, 0.7),
          label: shortName(baseOf(pathOf(at))),
        };
      }
    }
    return { nodes: nodes, links: EDGES };
  }

  // The cycles layout wraps its groups into rows, so the row width follows the
  // window: a phone gets four short rows instead of one wide picture shrunk to
  // a quarter and read through a magnifying glass.
  function cyclesWidth() {
    return (canvas.clientWidth || 1240) < 760 ? 760 : 1240;
  }

  function viewFor(name) {
    var key = name === 'cycles' ? 'cycles:' + cyclesWidth() : name;
    if (views[key]) return views[key];
    var built = name === 'cycles' ? buildCycles(cyclesWidth()) : name === 'folders' ? buildFolders() : buildAll();
    built.name = name;
    built.world = frame(built, 60);
    decorate(built);
    views[key] = built;
    return built;
  }

  function fit() {
    var w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    var k = Math.min((w - 48) / Math.max(1, view.world.w), (h - 48) / Math.max(1, view.world.h));
    cam.k = Math.max(0.04, Math.min(6, k));
    cam.x = (w - view.world.w * cam.k) / 2;
    cam.y = (h - view.world.h * cam.k) / 2;
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    draw();
  }

  function edgePath(list, colour, width) {
    if (!list || !list.length) return;
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (var i = 0; i < list.length; i += 1) {
      var a = view.nodes[list[i][0]], b = view.nodes[list[i][1]];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }

  function draw() {
    var w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);
    if (!view) return;
    ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * cam.x, dpr * cam.y);
    var s = 1 / cam.k;
    var font = function (size) { return (size * s) + 'px system-ui,-apple-system,"Segoe UI",sans-serif'; };

    if (view.hulls) {
      view.hulls.forEach(function (hull) {
        ctx.beginPath();
        ctx.arc(hull.x, hull.y, hull.r, 0, Math.PI * 2);
        ctx.fillStyle = C.hull;
        ctx.fill();
        ctx.strokeStyle = C.hullLine;
        ctx.lineWidth = s;
        ctx.setLineDash([5 * s, 4 * s]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = font(10.5);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = C.label;
        ctx.fillText(hull.label, hull.x, hull.y - hull.r - 8 * s);
      });
    }

    edgePath(view.links, C.edge, Math.max(0.6, s));
    if (view.cutLinks && view.cutLinks.length) edgePath(view.cutLinks, C.cut, Math.max(1.1, 2 * s));

    var focus = hover || selected;
    if (focus && focus.links && focus.links.length) {
      ctx.strokeStyle = 'rgba(37,99,235,.7)';
      ctx.lineWidth = Math.max(1.1, 2 * s);
      ctx.beginPath();
      focus.links.forEach(function (other) {
        ctx.moveTo(focus.x, focus.y);
        ctx.lineTo(other.x, other.y);
      });
      ctx.stroke();
    }

    // A label is readable only once the picture is zoomed enough for it: the cut
    // is view-wide, and a node in a small ring or in focus always gets one.
    var need = view.name === 'all' ? 1.3 : view.name === 'folders' ? 1.0 : 1.15;
    // One label per spot: the first one to claim a box wins, the next is skipped
    // instead of stacked on top of it. Cut labels claim first - they are what the
    // cycles view exists for.
    ctx.font = font(10.5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var taken = [];
    function room(x, y, text) {
      var w = ctx.measureText(text).width + 6 * s, h = 11 * s;
      var box = { a: x - w / 2, b: y - h / 2, c: x + w / 2, d: y + h / 2 };
      for (var i = 0; i < taken.length; i += 1) {
        var other = taken[i];
        if (box.a < other.c && box.c > other.a && box.b < other.d && box.d > other.b) return false;
      }
      taken.push(box);
      return true;
    }
    if (view.cutLabels) view.cutLabels.forEach(function (label) { room(label.x, label.y, label.text); });

    view.nodes.forEach(function (node) {
      var isFocus = node === focus;
      var r = node.r + (isFocus ? 2 : 0);
      if (node.kind === 'ext') {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx.fillStyle = C.ext;
        ctx.fill();
      } else {
        var hot = node.kind === 'folder' ? node.cycles > 0 : inCycle(node.i);
        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx.fillStyle = hot ? C.hot : C.node;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = Math.max(0.8, 1.2 * s);
        ctx.stroke();
        if (node.kind === 'file' && node.importers > 0) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r + 4 * s, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(37,99,235,.45)';
          ctx.lineWidth = Math.max(0.8, 1.4 * s);
          ctx.stroke();
        }
      }
      if (isFocus) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 3 * s, 0, Math.PI * 2);
        ctx.strokeStyle = C.hot;
        ctx.lineWidth = Math.max(1.2, 2 * s);
        ctx.stroke();
      }
      var named = isFocus || cam.k >= need || (node.always && (node.kind === 'folder' || node.r * cam.k >= 3.2));
      if (named) {
        var ly = node.y + r + 9.5 * s;
        if (isFocus || room(node.x, ly, node.label)) {
          ctx.lineWidth = 3 * s;
          ctx.strokeStyle = C.halo;
          ctx.strokeText(node.label, node.x, ly);
          ctx.fillStyle = C.label;
          ctx.fillText(node.label, node.x, ly);
        }
      }
    });

    if (view.cutLabels) {
      view.cutLabels.forEach(function (label) {
        ctx.lineWidth = 3 * s;
        ctx.strokeStyle = C.halo;
        ctx.strokeText(label.text, label.x, label.y);
        ctx.fillStyle = C.cutText;
        ctx.fillText(label.text, label.x, label.y);
      });
    }
  }

  // Adjacency for the highlight pass: built once per view.

  function toWorld(px, py) {
    return { x: (px - cam.x) / cam.k, y: (py - cam.y) / cam.k };
  }

  function pick(wx, wy) {
    var best = null, bestD = Infinity;
    for (var i = 0; i < view.nodes.length; i += 1) {
      var node = view.nodes[i];
      var dx = node.x - wx, dy = node.y - wy;
      var d = Math.sqrt(dx * dx + dy * dy);
      var reach = Math.max(node.r + 4, 8 / cam.k);
      if (d <= reach && d < bestD) { best = node; bestD = d; }
    }
    return best;
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function addRow(dl, key, value) {
    dl.appendChild(el('dt', null, key));
    dl.appendChild(el('dd', null, value));
  }

  function openPanel(node) {
    while (panel.firstChild) panel.removeChild(panel.firstChild);
    panel.hidden = false;
    var close = el('button', 'close', '\\u00d7');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', function () { hidePanel(); });
    panel.appendChild(close);

    if (node.kind === 'folder') {
      panel.appendChild(el('p', 'path', node.dir));
      var dl = el('dl');
      addRow(dl, 'files', fmtInt(node.files.length));
      addRow(dl, 'rloc', fmtInt(node.rloc));
      addRow(dl, 'dup_lines', fmtInt(node.dup));
      addRow(dl, 'in a cycle', fmtInt(node.cycles));
      addRow(dl, 'worst file', node.top < 0 ? '-' : baseOf(pathOf(node.top)));
      panel.appendChild(dl);
      panel.appendChild(el('p', 'note', 'a folder, not a file: switch to Cycles or All modules for one file'));
    } else {
      var row = FILES[node.i];
      panel.appendChild(el('p', 'path', row[I.path]));
      var list = el('dl');
      addRow(list, 'score', fmt(row[I.score]));
      addRow(list, 'loc', fmt(row[I.loc]));
      addRow(list, 'rloc', fmt(row[I.rloc]));
      addRow(list, 'dup_lines', fmt(row[I.dup_lines]));
      addRow(list, 'in_cycle', row[I.in_cycle] === null || row[I.in_cycle] === undefined ? '-' : row[I.in_cycle] ? 'yes' : 'no');
      addRow(list, 'complexity', fmt(row[I.complexity]));
      addRow(list, 'logic_complexity', fmt(row[I.logic_complexity]));
      addRow(list, 'long_method', fmt(row[I.long_method]));
      addRow(list, 'max_cx_per_fn', fmt(row[I.max_cx_per_fn]));
      panel.appendChild(list);
      if (node.kind === 'ext') panel.appendChild(el('p', 'note', 'outside importer: it pulls on this cycle but is not in it'));
      panel.scrollTop = 0;
    }
    // The entry is a class, not a transition on a hidden element: [hidden] cannot
    // animate, so the element is shown first and lifted on the next frame.
    requestAnimationFrame(function () { panel.classList.add('open'); });
  }

  function hidePanel() {
    panel.classList.remove('open');
    panel.hidden = true;
    selected = null;
    draw();
  }

  function setHint() {
    hintEl.textContent = view.name === 'cycles'
      ? 'drag to pan, wheel to zoom, click a node for its metrics'
      : view.name === 'folders'
        ? 'folders, sized by file count; drag to pan, wheel to zoom'
        : 'every import edge; drag to pan, wheel to zoom';
  }

  function show(name) {
    view = viewFor(name);
    tabs.forEach(function (tab) { tab.setAttribute('aria-selected', String(tab.getAttribute('data-view') === name)); });
    emptyEl.hidden = !(name === 'cycles' && view.hulls.length === 0);
    selected = null;
    hover = null;
    touched = false;
    hidePanelQuiet();
    fit();
    setHint();
    draw();
  }

  // Node links for the highlight pass, and the outside pull each member carries:
  // both recomputed per view, never per frame.
  function decorate(built) {
    built.nodes.forEach(function (node) { node.links = []; });
    built.links.forEach(function (edge) {
      var a = built.nodes[edge[0]], b = built.nodes[edge[1]];
      if (!a || !b) return;
      a.links.push(b);
      b.links.push(a);
    });
    built.nodes.forEach(function (node) {
      if (node.kind === 'folder') return;
      var count = 0;
      for (var i = 0; i < GROUPS.length; i += 1) {
        GROUPS[i].externalImporters.forEach(function (entry) { if (entry[0] === node.i) count = Math.max(count, entry[1]); });
      }
      node.importers = count;
    });
  }

  function hidePanelQuiet() {
    panel.classList.remove('open');
    panel.hidden = true;
  }

  var pointers = {}, dragged = false, moved = 0, start = null, pinch = null;

  canvas.addEventListener('pointerdown', function (event) {
    canvas.setPointerCapture(event.pointerId);
    pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
    var ids = Object.keys(pointers);
    if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: cam.k };
      return;
    }
    dragged = true;
    moved = 0;
    start = { x: event.clientX, y: event.clientY, cx: cam.x, cy: cam.y };
    canvas.classList.add('dragging');
  });

  canvas.addEventListener('pointermove', function (event) {
    if (pointers[event.pointerId]) pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
    var ids = Object.keys(pointers);
    if (pinch && ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 0) {
        var mid = canvas.getBoundingClientRect();
        zoomAt((a.x + b.x) / 2 - mid.left, (a.y + b.y) / 2 - mid.top, (pinch.k * d) / pinch.d);
      }
      return;
    }
    if (dragged && start) {
      var dx = event.clientX - start.x, dy = event.clientY - start.y;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      cam.x = start.cx + dx;
      cam.y = start.cy + dy;
      touched = true;
      draw();
      return;
    }
    if (!view) return;
    var rect = canvas.getBoundingClientRect();
    var point = toWorld(event.clientX - rect.left, event.clientY - rect.top);
    var node = pick(point.x, point.y);
    canvas.style.cursor = node ? 'pointer' : 'grab';
    if (node !== hover) { hover = node; draw(); }
  });

  canvas.addEventListener('pointerup', function (event) {
    delete pointers[event.pointerId];
    if (Object.keys(pointers).length < 2) pinch = null;
    if (!dragged || !start) return;
    dragged = false;
    start = null;
    canvas.classList.remove('dragging');
    if (moved > 4 || !view) return;
    var rect = canvas.getBoundingClientRect();
    var point = toWorld(event.clientX - rect.left, event.clientY - rect.top);
    var node = pick(point.x, point.y);
    if (!node) { if (selected) hidePanel(); return; }
    selected = node;
    openPanel(node);
    draw();
  });

  canvas.addEventListener('pointercancel', function (event) {
    delete pointers[event.pointerId];
    dragged = false;
    start = null;
    pinch = null;
    canvas.classList.remove('dragging');
  });

  function zoomAt(px, py, factor) {
    var before = toWorld(px, py);
    cam.k = Math.max(0.04, Math.min(8, cam.k * factor));
    cam.x = px - before.x * cam.k;
    cam.y = py - before.y * cam.k;
    touched = true;
    draw();
  }

  canvas.addEventListener('wheel', function (event) {
    event.preventDefault();
    var rect = canvas.getBoundingClientRect();
    zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(-event.deltaY * 0.0016));
  }, { passive: false });

  document.getElementById('reset').addEventListener('click', function () { touched = false; fit(); draw(); });

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () { show(tab.getAttribute('data-view')); });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && selected) hidePanel();
  });

  window.addEventListener('resize', function () {
    resize();
    // A window that grew while the camera was untouched gets its picture back;
    // a camera the reader moved is theirs to keep.
    if (touched || !view) return;
    if (view.name === 'cycles') view = viewFor('cycles');
    fit();
    draw();
  });

  resize();
  show('cycles');
})();
</script>
</body>
</html>
`;
}

export default render;








// The tables page: a pure function from a slice to one self-contained string. Inline
// styles, no script, no external reference, no timestamp and no machine path, so two
// renders of one slice are byte-identical (architecture.md § Ranking, § Artifacts).
//
// It carries the ranking, never the picture: the picture is graph.html, its own file.

import pkg from '../../package.json' with { type: 'json' };

import { rank } from '../core/rank.js';
import { MARK } from './brand.js';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function show(value) {
  return value === null || value === undefined ? '—' : esc(value);
}

function rows(list, cells) {
  return list.map((item) => `<tr>${cells(item).map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('');
}

export function render(slice) {
  const ranked = rank(slice);
  const files = ranked.files;
  const analyzers = slice.meta?.analyzers ?? [];
  const cycles = slice.cycles ?? [];
  const clones = slice.clones ?? [];
  const counts = slice.meta?.counts ?? { files: (slice.files ?? []).length, cycles: cycles.length, clones: clones.length };
  const weights = ranked.weights ?? {};
  const graph = slice.graphDegraded === true || slice.meta?.graphDegraded === true;

  const weightRows = Object.entries(weights)
    .map(([field, weight]) => `<tr><td>${esc(field)}</td><td class="num">${esc(weight)}</td></tr>`)
    .join('');

  const analyzerRows = analyzers
    .map((analyzer) => `<tr><td>${esc(analyzer.id)}</td><td>${esc(analyzer.status)}</td><td>${analyzer.status === 'ok' ? '' : esc(analyzer.reason ?? '')}</td></tr>`)
    .join('');

  const fileRows = rows(files, (file) => [
    esc(file.path),
    show(file.loc),
    show(file.rloc),
    show(file.dup_lines),
    show(file.in_cycle),
    show(file.score),
  ]);

  const cycleRows = cycles
    .map((cycle) => `<li data-kind="${esc(cycle.kind)}">${cycle.members.map(esc).join(' → ')}</li>`)
    .join('');

  const cloneRows = clones
    .map((clone) => `<li>${esc(clone.a.path)}:${esc(clone.a.start)}-${esc(clone.a.end)} ↔ ${esc(clone.b.path)}:${esc(clone.b.start)}-${esc(clone.b.end)} (${esc(clone.lines)} lines)</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>codetriage report</title>
<style>
:root{--bg:#0f1216;--card:#171c22;--line:#252c35;--fg:#e6e9ee;--mut:#9aa4b2;--red:#e5534b}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 -apple-system,"Segoe UI",Roboto,sans-serif}
header{padding:11px 18px;border-bottom:1px solid var(--line);background:var(--card);display:flex;gap:14px;align-items:center;flex-wrap:wrap}
h1{font-size:17px;margin:0;font-weight:600;white-space:nowrap}
svg.mark{width:28px;height:28px;flex:0 0 auto}
.ver{font-size:12px;font-weight:400;color:var(--mut);margin-left:6px}
.sub{color:var(--mut);font-size:13px}
main{padding:22px 26px 60px;max-width:1400px}
h2{font-size:16px;margin:26px 0 10px;padding-bottom:6px;border-bottom:1px solid var(--line);font-weight:600}
h2:first-child{margin-top:0}
p{margin:6px 0;color:var(--mut)}
table{width:100%;border-collapse:collapse;margin:8px 0;font-size:13px}
th,td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--line)}
th{color:var(--mut);font-weight:500}
.num{text-align:right;font-variant-numeric:tabular-nums}
#files td:nth-child(2),#files td:nth-child(3),#files td:nth-child(4),#files td:nth-child(6){text-align:right;font-variant-numeric:tabular-nums}
.red{color:var(--red)}
ul{margin:6px 0;padding-left:20px}
li{margin:3px 0;font-size:13px}
@media (max-width:640px){header{padding:9px 12px;gap:8px}main{padding:16px 12px 40px}}
</style>
</head>
<body>
<header>
  ${MARK}
  <h1>codetriage<span class="ver">${esc(pkg.version)}</span></h1>
  <div class="sub">the ranked tables; the picture is graph.html</div>
</header>
<main>
<section id="counts"><h2>Counts</h2>
<p><b>${esc(counts.files)}</b> files · <b>${esc(counts.cycles)}</b> cycles · <b>${esc(counts.clones)}</b> clone pairs${graph ? ' · <span class="red">the import graph is degraded: cycles were not measured</span>' : ''}</p></section>
<section id="analyzers"><h2>Analyzers</h2>
<table><thead><tr><th>analyzer</th><th>status</th><th>reason</th></tr></thead><tbody>${analyzerRows}</tbody></table></section>
<section id="weights"><h2>Ranking weights</h2>
<table><thead><tr><th>field</th><th class="num">weight</th></tr></thead><tbody>${weightRows}</tbody></table></section>
<section id="files"><h2>Ranked files</h2>
<table><thead><tr><th>path</th><th class="num">loc</th><th class="num">rloc</th><th class="num">dup_lines</th><th>in_cycle</th><th class="num">score</th></tr></thead><tbody>${fileRows}</tbody></table></section>
<section id="cycles"><h2>Cycles</h2>
<ul>${cycleRows || '<li>none</li>'}</ul></section>
<section id="clones"><h2>Clone pairs</h2>
<ul>${cloneRows || '<li>none</li>'}</ul></section>
</main>
</body>
</html>
`;
}

export default render;

// The HTML report: a pure function from a slice to one self-contained string.
// Inline styles, no script, no external reference, no timestamp and no machine
// path. It renders from the slice it is given, ranked by the one ranker, so two
// renders of one slice are byte-identical (architecture.md § Ranking, § Artifacts).

import pkg from '../../package.json' with { type: 'json' };

import { rank } from '../core/rank.js';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function show(value) {
  return value === null || value === undefined ? '—' : esc(value);
}

export function render(slice) {
  const ranked = rank(slice);
  const files = ranked.files;
  const analyzers = slice.meta?.analyzers ?? [];
  const cycles = slice.cycles ?? [];
  const clones = slice.clones ?? [];
  const counts = slice.meta?.counts ?? { files: (slice.files ?? []).length, cycles: cycles.length, clones: clones.length };
  const weights = ranked.weights ?? {};

  const weightRows = Object.entries(weights)
    .map(([field, weight]) => `<tr><td>${esc(field)}</td><td>${esc(weight)}</td></tr>`)
    .join('');

  const analyzerRows = analyzers
    .map((analyzer) => `<tr><td>${esc(analyzer.id)}</td><td>${esc(analyzer.status)}</td><td>${analyzer.status === 'ok' ? '' : esc(analyzer.reason ?? '')}</td></tr>`)
    .join('');

  const fileRows = files
    .map((file) => `<tr><td>${esc(file.path)}</td><td>${show(file.loc)}</td><td>${show(file.rloc)}</td><td>${show(file.dup_lines)}</td><td>${show(file.in_cycle)}</td><td>${show(file.score)}</td></tr>`)
    .join('');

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
<title>codetriage report</title>
<style>
body{font-family:system-ui,sans-serif;margin:2rem;color:#1a1a1a}
h1{font-size:1.4rem}
.ver{font-size:.72em;font-weight:400;color:#6b7280;margin-left:.4rem}
section{margin:1.5rem 0}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #ddd;padding:.35rem .5rem;text-align:left}
th{background:#f4f4f4}
</style>
</head>
<body>
<h1>codetriage report <span class="ver">${esc(pkg.version)}</span></h1>
<section id="counts"><h2>Counts</h2><p>${esc(counts.files)} files, ${esc(counts.cycles)} cycles, ${esc(counts.clones)} clone pairs</p></section>
<section id="analyzers"><h2>Analyzers</h2><table><thead><tr><th>analyzer</th><th>status</th><th>reason</th></tr></thead><tbody>${analyzerRows}</tbody></table></section>
<section id="weights"><h2>Ranking weights</h2><table><thead><tr><th>field</th><th>weight</th></tr></thead><tbody>${weightRows}</tbody></table></section>
<section id="files"><h2>Ranked files</h2><table><thead><tr><th>path</th><th>loc</th><th>rloc</th><th>dup_lines</th><th>in_cycle</th><th>score</th></tr></thead><tbody>${fileRows}</tbody></table></section>
<section id="cycles"><h2>Cycles</h2><ul>${cycleRows || '<li>none</li>'}</ul></section>
<section id="clones"><h2>Clone pairs</h2><ul>${cloneRows || '<li>none</li>'}</ul></section>
</body>
</html>
`;
}

export default render;

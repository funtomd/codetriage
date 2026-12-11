// The human page: one self-contained document that carries both halves of the slice -
// the picture the owner's pilot drew and the tables behind it - in the pilot's own
// styling. No clock, no machine path, no external reference, so two renders of one
// slice are byte-identical (architecture.md § Ranking, § Artifacts).
//
// The graph half is graph-html.js: it owns the page shell, the palette and the
// interaction; this file contributes the tables and hands them over as one section.

import { rank } from '../core/rank.js';
import { render as renderGraph } from './graph-html.js';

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
    `<span class="num">${show(file.loc)}</span>`,
    `<span class="num">${show(file.rloc)}</span>`,
    `<span class="num">${show(file.dup_lines)}</span>`,
    show(file.in_cycle),
    `<span class="num">${show(file.score)}</span>`,
  ]);

  const cycleRows = cycles
    .map((cycle) => `<li data-kind="${esc(cycle.kind)}">${cycle.members.map(esc).join(' → ')}</li>`)
    .join('');

  const cloneRows = clones
    .map((clone) => `<li>${esc(clone.a.path)}:${esc(clone.a.start)}-${esc(clone.a.end)} ↔ ${esc(clone.b.path)}:${esc(clone.b.start)}-${esc(clone.b.end)} (${esc(clone.lines)} lines)</li>`)
    .join('');

  const report = `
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
`;

  return renderGraph(slice, report);
}

export default render;

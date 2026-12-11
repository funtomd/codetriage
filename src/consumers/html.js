// The tables half of the human page: a pure function from a slice to the report
// section that graph-html.js mounts beside its picture. Inline markup only, no
// clock, no machine path, no external reference, so two renders of one slice are
// byte-identical (architecture.md § Ranking, § Artifacts).
//
// The page shell, the palette and the graph belong to graph-html.js; this file hands
// it the counts, the analyzers, the weights, the ranked files, the cycles and the
// clones, in that page's own styling.

import { rank } from '../core/rank.js';
import { render as renderGraph } from './graph-html.js';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function show(value) {
  return value === null || value === undefined ? '—' : esc(value);
}

function rows(list, cells, attributes = () => '') {
  return list.map((item, at) => `<tr${attributes(item, at)}>${cells(item, at).map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('');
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

  // How urgent a row is, is the rank itself: the list arrives hottest first, so the
  // bands are read off its position and never off a threshold someone invented. A
  // small slice still gets one red row, and no band can swallow the others.
  const hot = Math.max(1, Math.ceil(files.length * 0.05));
  const warm = Math.max(hot, Math.ceil(files.length * 0.2));

  const fileRows = rows(
    files,
    (file) => [
      esc(file.path),
      show(file.loc),
      show(file.rloc),
      show(file.dup_lines),
      file.in_cycle === true ? '<span class="cyc">true</span>' : show(file.in_cycle),
      show(file.score),
    ],
    (file, at) => (at < hot ? ' class="hot"' : at < warm ? ' class="warm"' : ''),
  );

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
<section id="files"><h2>Ranked files<span class="hint">the top 5% in red, the next 15% in amber; a file in a cycle is red</span></h2>
<table><thead><tr><th>path</th><th class="num">loc</th><th class="num">rloc</th><th class="num">dup_lines</th><th>in_cycle</th><th class="num">score</th></tr></thead><tbody>${fileRows}</tbody></table></section>
<section id="cycles"><h2>Cycles</h2>
<ul>${cycleRows || '<li>none</li>'}</ul></section>
<section id="clones"><h2>Clone pairs</h2>
<ul>${cloneRows || '<li>none</li>'}</ul></section>
`;

  return renderGraph(slice, report);
}

export default render;

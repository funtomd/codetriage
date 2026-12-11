// The MCP server (contracts/mcp.md): a consumer that holds one slice in memory and
// answers JSON-RPC 2.0 frames over stdio. It never calls an analyzer per request.
// Nothing but a frame reaches the output; a bad frame is answered and the next one
// is still served.

import pkg from '../../package.json' with { type: 'json' };
import { externalImporterCounts } from '../core/graph.js';
import { rank } from '../core/rank.js';
import { recordOf } from '../core/serialise.js';

const PROTOCOL_VERSIONS = ['2025-06-18', '2026-07-28'];
const DEFAULT_PROTOCOL = '2025-06-18';

const WORST_FILES_METRICS = [
  'score',
  'loc',
  'rloc',
  'dup_lines',
  'complexity',
  'logic_complexity',
  'max_cx_per_fn',
  'long_method',
  'in_cycle',
];

const REPORTS = Object.freeze(['files', 'file', 'deps', 'cycles', 'duplicates', 'summary', 'all']);

// A per-file edge list is capped: an answer an agent must read, not a dump of the whole
// graph. The total says how many there were, so a truncated list never reads as "all".
const EDGE_LIST_CAP = 50;

const TOOLS = [
  {
    name: 'codetriage',
    description: [
      'Report on the sliced repository. Pick what to report with the required `report` argument:',
      'summary for the project in one screen (counts, sums, analyzers), files for the worst files only (ranked, capped by n),',
      'file for one path (record, score, rank, cycle, measured flags), deps for one path (its imports and importers, the cycle it sits in,',
      'that group edges and the cuts that break it), cycles and duplicates for the two structural lists,',
      'all for an export of every file row as metrics/v1 defines it (no ranking, ~289 KB / 1439 rows and ~675 KB / 3090 rows',
      'on the two pilot repositories, so use it when you want to rank or process the whole set yourself).',
      '`duplicates` returns every clone pair, not a count: both paths with the start and end line of each,',
      'plus the pair line and token counts — about 400 KB for 1839 pairs on the 3090-file pilot,',
      '4.6 KB for the 26 pairs under `src/services` — so pass `path` to narrow it to a subtree.',
      'Both file and deps answer both directions for one path: `importsTotal` and `importedByTotal` are the true counts,',
      '`imports` and `importedBy` hold the first ' + EDGE_LIST_CAP + ' paths of each, so a list shorter than its total',
      'is truncated, not the whole answer.',
      '`path` narrows summary, files, duplicates and all to one subtree and names one file for file and deps; it takes a',
      'repository-relative prefix, a path that starts with the repository root or with `~`, on Windows or POSIX,',
      'and an answer that was narrowed says which subtree in `scope` (null means the whole repository).',
    ].join(' '),
    inputSchema: {
      type: 'object',
      properties: {
        report: { type: 'string', enum: REPORTS },
        path: { type: 'string' },
        metric: { type: 'string', enum: WORST_FILES_METRICS },
        n: { type: 'integer', minimum: 1, maximum: 1000 },
      },
      required: ['report'],
      additionalProperties: false,
    },
  },
];

// The fields a record may carry as null when nobody measured them. `measured` answers the
// one question a null cannot: was this field measured, or is the number unknown?
const MEASURED_FIELDS = Object.freeze(['loc', 'rloc', 'dup_lines', 'in_cycle', 'complexity', 'logic_complexity', 'max_cx_per_fn', 'long_method']);

function invalidParams(message, data) {
  return Object.assign(new Error(message), { rpcCode: -32602, data });
}

function unknownFile(path, files) {
  return invalidParams(`unknown file: ${path}`, { closest: closestPaths(files, path) });
}

// Up to five paths worth trying: an exact case-folded hit first, then the same basename,
// then the longest shared prefix. Deterministic, so a client can cache the answer.
function closestPaths(files, wanted) {
  const target = String(wanted).toLowerCase();
  const baseOf = (value) => value.slice(value.lastIndexOf('/') + 1).toLowerCase();
  const scored = files.map((file) => {
    const candidate = file.path.toLowerCase();
    let prefix = 0;
    while (prefix < candidate.length && prefix < target.length && candidate[prefix] === target[prefix]) prefix += 1;
    const score = (candidate === target ? 1e6 : 0) + (baseOf(file.path) === baseOf(target) ? 1e4 : 0) + prefix;
    return { path: file.path, score };
  });
  scored.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return scored.slice(0, 5).map((entry) => entry.path);
}

function errorFrame(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0', id: id ?? null, error };
}

function resultFrame(id, result) {
  return { jsonrpc: '2.0', id, result };
}

// Read a raw line just far enough to answer two questions the lazy path asks before it
// has a slice: is this a call, and which request is the answer for.
function wantsSlice(line) {
  try {
    const message = JSON.parse(line);
    return message !== null && typeof message === 'object' && message.method === 'tools/call';
  } catch {
    return false;
  }
}

function idOf(line) {
  try {
    const message = JSON.parse(line);
    if (message !== null && typeof message === 'object' && 'id' in message) return message.id;
  } catch {
    // no id to address: answered with null, exactly as a parse error is
  }
  return null;
}

function methodOf(line) {
  try {
    const message = JSON.parse(line);
    if (message !== null && typeof message === 'object' && typeof message.method === 'string') return message.method;
  } catch {
    // a frame we cannot read has no method; it is answered as a parse error
  }
  return null;
}

function isAbsolutePath(value) {
  return /^[A-Za-z]:\//.test(value) || value.startsWith('/');
}

const posix = (value) => String(value).replace(/\\/g, '/');

function realpathOf(runtime, value) {
  if (!value || typeof runtime?.realpath !== 'function') return null;
  try {
    return posix(runtime.realpath(value));
  } catch {
    return null; // a path that does not exist has no real path; the spelled form still counts
  }
}

// --- one case answer for the whole server ---------------------------------------------------
// Case folding is a property of the filesystem, not of the platform: a case-insensitive mount under
// Linux (WSL `/mnt/c`) folds, and a case-sensitive one on a Mac can refuse. So it is asked, once per
// slice, and every report that decides case reads the same answer.
//
// The sample is a path the slice already holds — one letter of it is case-flipped and the runtime
// answers both halves: does the flipped twin exist, and does it resolve to the same file. No probe
// file is written and no platform is guessed; the platform is only the fallback when the filesystem
// cannot be asked: no sample, no `exists` port, or a sample that has since disappeared from disk.
const caseAnswers = new WeakMap();

function caseSample(slice) {
  const root = typeof slice?.root === 'string' && slice.root !== '' ? posix(slice.root).replace(/\/+$/, '') : null;
  if (root === null || !Array.isArray(slice?.files)) return null;
  // The first file that carries a letter: a path made only of digits, dots and slashes cannot be
  // case-flipped, and falling back to the platform because the first file happens to be one of those
  // would bring back the very disagreement this answer exists to remove.
  for (const file of slice.files) {
    if (typeof file?.path !== 'string' || file.path === '') continue;
    const relative = posix(file.path);
    const letters = [...relative];
    for (let index = letters.length - 1; index >= 0; index -= 1) {
      const letter = letters[index];
      if (!/[A-Za-z]/.test(letter)) continue;
      const flipped = letters.map((char, at) => (at === index ? (char === char.toLowerCase() ? char.toUpperCase() : char.toLowerCase()) : char)).join('');
      return { relative, flippedRelative: flipped, absolute: `${root}/${relative}`, flippedAbsolute: `${root}/${flipped}` };
    }
  }
  return null;
}

// true / false when the filesystem answered, null when it cannot be asked with what we hold.
function probeFoldsCase(slice, runtime) {
  const sample = caseSample(slice);
  if (sample === null || typeof runtime?.exists !== 'function') return null;
  // The probe is lazy — it runs on the first call that carries a path, not when the slice is built — so
  // the sample may have been deleted since (a checkout, a rename). A missing original makes the missing
  // twin meaningless: that is "cannot ask", never "does not fold".
  if (!runtime.exists(sample.absolute)) return null;
  if (!runtime.exists(sample.flippedAbsolute)) return false; // a folding filesystem would hold it
  const original = realpathOf(runtime, sample.absolute);
  const twin = realpathOf(runtime, sample.flippedAbsolute);
  if (original === null || twin === null) return false;
  if (original === twin) return true; // the platform canonicalises case in its real path
  const bothSpellings = (Array.isArray(slice?.files) ? slice.files : []).some(
    (file) => typeof file?.path === 'string' && posix(file.path).toLowerCase() === sample.relative.toLowerCase() && posix(file.path) !== sample.relative,
  );
  return !bothSpellings;
}

function platformFoldsCase(runtime) {
  const platform = runtime?.platform ?? process.platform;
  return platform === 'win32' || platform === 'darwin';
}

// The one answer. Every case decision in this module goes through it — the root comparison, the
// prefix match of files/summary/duplicates, and report=file — so the reports cannot disagree.
export function foldFor(slice, runtime) {
  const key = slice !== null && typeof slice === 'object' ? slice : null;
  if (key !== null && caseAnswers.has(key)) return caseAnswers.get(key);
  const answer = probeFoldsCase(key, runtime) ?? platformFoldsCase(runtime);
  if (key !== null) caseAnswers.set(key, answer);
  return answer;
}

const folderFor = (slice, runtime) => (foldFor(slice, runtime) ? (text) => String(text).toLowerCase() : (text) => String(text));

// One normaliser for every report that reads `path`. An absolute Windows path, an absolute POSIX
// path, a path that already starts with the server root, backslashes, a leading `./` and a
// trailing `/` all become a repository-relative POSIX prefix. The root itself, an empty string and
// `.` mean the whole repository, which is the empty prefix. A path outside the root is a usage
// error that names the root, because a silently empty answer reads as "nothing to fix here".
//
// The root and the given path are compared both as spelled and through the runtime's realpath, so
// a repository reached through a symlinked directory (macOS `/tmp` -> `/private/tmp`) still matches.
function normalisePath(slice, value, runtime) {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw invalidParams('path must be a string');
  let path = posix(value.trim());
  if (path === '' || path === '.' || path === './') return '';

  if (path === '~' || path.startsWith('~/')) {
    const home = runtime?.homedir?.();
    // Without a home directory there is nothing to expand against: the form is a usage error, not
    // a prefix that silently matches no file.
    if (typeof home !== 'string' || home === '') throw invalidParams(`a ~ path needs a home directory: ${value}`);
    // A home of `/` must not turn `~/x` into `//x`.
    path = posix(`${posix(home).replace(/\/+$/, '')}${path.slice(1)}`);
  }

  const fold = folderFor(slice, runtime);
  const roots = [];
  const addRoot = (candidate) => {
    if (typeof candidate !== 'string' || candidate === '') return;
    const trimmed = posix(candidate).replace(/\/+$/, '');
    if (!roots.includes(trimmed)) roots.push(trimmed);
  };
  addRoot(slice?.root);
  addRoot(realpathOf(runtime, slice?.root));

  if (roots.length > 0) {
    // Only an absolute path is resolved: `realpath` resolves a relative one against the server's
    // own working directory, which is not the repository root and would hand back another subtree.
    const candidates = [path];
    if (isAbsolutePath(path)) {
      const resolved = realpathOf(runtime, path);
      if (resolved !== null && resolved !== path) candidates.push(resolved);
    }
    let matched = null;
    for (const candidate of candidates) {
      for (const root of roots) {
        if (fold(candidate) === fold(root)) return '';
        // Folding can change a string's length, so the tail is only cut when the head really is
        // the root; otherwise this candidate is not a match at all.
        if (fold(candidate).startsWith(`${fold(root)}/`) && fold(candidate.slice(0, root.length)) === fold(root)) {
          path = candidate.slice(root.length + 1);
          matched = root;
          break;
        }
      }
      if (matched !== null) break;
    }
    if (matched === null && isAbsolutePath(path)) throw outsideRoot(value, slice.root ?? roots[0]);
  } else if (isAbsolutePath(path)) {
    throw outsideRoot(value, null);
  }

  // Collapse `.`, `//` and `..` once, so `app/../x` cannot pretend to be a prefix and `..` above
  // the root is the same usage error as an absolute path outside it.
  const segments = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) throw outsideRoot(value, slice.root ?? roots[0]);
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.join('/');
}

function outsideRoot(value, root) {
  return invalidParams(`path is outside the repository root: ${value}; the root is ${root ?? '(unknown)'}`);
}

// A prefix holds the file itself and everything under it: `app` never matches `app2/x.ts`. The
// comparison reads the one case answer of the slice, so files, summary, duplicates and report=file
// cannot disagree about what folds.
function underPrefix(slice, filePath, prefix, runtime) {
  if (prefix === '') return true;
  const fold = folderFor(slice, runtime);
  const candidate = fold(filePath);
  const wanted = fold(prefix);
  return candidate === wanted || candidate.startsWith(`${wanted}/`);
}

function worstFiles(slice, params, runtime) {
  const metric = params.metric ?? 'score';
  if (!WORST_FILES_METRICS.includes(metric)) throw invalidParams(`unknown metric: ${metric}`);
  const n = params.n ?? 20;
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw invalidParams(`n must be an integer in 1..1000, got ${n}`);
  const prefix = normalisePath(slice, params.path, runtime);

  const files = (slice.files ?? []).filter((file) => underPrefix(slice, file.path, prefix, runtime));
  const working = { schema: slice.schema, files };
  const ranked = metric === 'score' ? rank(working, { limit: n }) : rank(working, { metric, limit: n });

  return {
    metric,
    n,
    weights: ranked.weights,
    total: files.length,
    excluded: ranked.excluded,
    files: ranked.files.map((file) => ({ ...file, score: metric === 'score' ? file.score : file[metric] })),
  };
}

function compareBytes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function sliceEdges(slice) {
  return Array.isArray(slice?.edges) ? slice.edges : [];
}

function groupOf(slice, path) {
  return (slice.cycles ?? []).find((cycle) => Array.isArray(cycle.members) && cycle.members.includes(path)) ?? null;
}

// The two neighbour lists of one file, sorted, capped, with the true totals, and the
// cycle summary. Every report that answers about one file reads this, so file and deps
// cannot disagree about what imports what.
function graphOf(slice, path) {
  const imports = new Set();
  const importedBy = new Set();
  for (const edge of sliceEdges(slice)) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const [from, to] = edge;
    if (from === path) imports.add(to);
    if (to === path) importedBy.add(from);
  }
  const sortedImports = [...imports].sort(compareBytes);
  const sortedImporters = [...importedBy].sort(compareBytes);
  const group = groupOf(slice, path);
  return {
    imports: sortedImports.slice(0, EDGE_LIST_CAP),
    importsTotal: sortedImports.length,
    importedBy: sortedImporters.slice(0, EDGE_LIST_CAP),
    importedByTotal: sortedImporters.length,
    scc: group ? { id: group.id ?? null, size: group.members.length } : null,
  };
}

function cutsOf(group) {
  if (!Array.isArray(group.cuts)) return null;
  return group.cuts.map((cut) => ({ edge: [...cut.edge], components: cut.components, largest: cut.largest }));
}

function cyclesPayload(slice) {
  const edges = sliceEdges(slice);
  const groups = (slice.cycles ?? []).map((cycle) => {
    const members = [...cycle.members];
    // A barrel pulled by forty modules must not be merged into its own cycle, so the
    // count of importers outside the group travels with every member.
    const externalImporters = externalImporterCounts(members, edges);
    const payload = {
      id: cycle.id ?? null,
      kind: cycle.kind,
      members,
      edges: Array.isArray(cycle.edges) ? cycle.edges.map((edge) => [...edge]) : [],
      cuts: cutsOf(cycle),
      externalImporters,
    };
    if (payload.cuts === null) payload.note = cycle.note ?? null;
    return payload;
  });
  return { total: groups.length, groups };
}

function duplicatesPayload(slice, params, runtime) {
  const prefix = normalisePath(slice, params.path, runtime);
  const pairs = (slice.clones ?? [])
    .filter((clone) => prefix === '' || underPrefix(slice, clone.a.path, prefix, runtime) || underPrefix(slice, clone.b.path, prefix, runtime))
    .map((clone) => ({
      a: { path: clone.a.path, start: clone.a.start, end: clone.a.end },
      b: { path: clone.b.path, start: clone.b.start, end: clone.b.end },
      lines: clone.lines,
      tokens: clone.tokens,
    }));
  return { total: pairs.length, pairs };
}

// One file, answered from the slice that is already in memory: no analyzer runs here, the
// ranking is a pure function over the same records the other tools read.
//
// The exact slice path wins on every filesystem. Only where the filesystem itself folds case is a
// case-insensitive second pass allowed, and it must land on exactly one file: a folding filesystem
// cannot hold two paths that differ only by case, so two matches there is a defect to report, never
// a guess to make. The payload always carries the slice's own spelling, so a caller that asked in
// another case learns the real one.
function resolveFile(slice, params, runtime) {
  const wanted = normalisePath(slice, params.path, runtime);
  if (wanted === '') throw invalidParams('path must be a non-empty repository-relative string');
  const files = Array.isArray(slice.files) ? slice.files : [];
  let file = files.find((entry) => entry.path === wanted) ?? null;
  if (file === null && foldFor(slice, runtime)) {
    const folded = files.filter((entry) => typeof entry?.path === 'string' && entry.path.toLowerCase() === wanted.toLowerCase());
    if (folded.length > 1) {
      throw Object.assign(
        new Error(`ambiguous path: ${wanted} matches ${folded.length} files on a case-folding filesystem: ${folded.map((entry) => entry.path).join(', ')}`),
        { rpcCode: -32603 },
      );
    }
    file = folded[0] ?? null;
  }
  if (file === null) throw unknownFile(wanted, files);
  return file;
}

function fileReport(slice, params, runtime) {
  const file = resolveFile(slice, params, runtime);

  const ranking = rank({ schema: slice.schema, files: Array.isArray(slice.files) ? slice.files : [] });
  const position = ranking.files.findIndex((entry) => entry.path === file.path);
  const group = groupOf(slice, file.path);

  const measured = {};
  for (const field of MEASURED_FIELDS) measured[field] = file[field] !== null && file[field] !== undefined;

  return {
    path: file.path,
    record: recordOf(file),
    score: ranking.files[position]?.score ?? 0,
    rank: { position: position + 1, of: (Array.isArray(slice.files) ? slice.files : []).length },
    cycle: group ? { kind: group.kind, members: [...group.members] } : null,
    ...graphOf(slice, file.path),
    measured,
  };
}

// One file as the graph sees it: the two neighbour lists, the cycle summary and, when
// the file sits in a cycle, the whole group with its edges and cuts — the subgraph an
// agent needs to plan a cut.
function depsReport(slice, params, runtime) {
  const file = resolveFile(slice, params, runtime);
  const group = groupOf(slice, file.path);
  let cycle = null;
  if (group) {
    const cuts = cutsOf(group);
    cycle = { id: group.id ?? null, members: [...group.members], edges: Array.isArray(group.edges) ? group.edges.map((edge) => [...edge]) : [], cuts };
    if (cuts === null) cycle.note = group.note ?? null;
  }
  return { path: file.path, ...graphOf(slice, file.path), cycle };
}

// The whole slice in one answer, including what was and was not measured: the analyzer table
// carries the status and the reason of every registered analyzer, and `unmeasured_files`
// counts, per field, how many records carry a null.
function projectSummary(slice, params, runtime) {
  const prefix = normalisePath(slice, params.path, runtime);
  const files = (Array.isArray(slice.files) ? slice.files : []).filter((file) => underPrefix(slice, file.path, prefix, runtime));
  const byLanguage = {};
  const sums = { loc: 0, rloc: 0 };
  const unmeasured = {};
  for (const file of files) {
    byLanguage[file.language] = (byLanguage[file.language] ?? 0) + 1;
    for (const field of ['loc', 'rloc']) {
      if (typeof file[field] === 'number') sums[field] += file[field];
    }
    for (const field of MEASURED_FIELDS) {
      if (file[field] === null || file[field] === undefined) unmeasured[field] = (unmeasured[field] ?? 0) + 1;
    }
  }
  // And the two structural counts, over the same subtree: a cycle group or a clone pair belongs
  // to it when any of its sides is under the prefix, which is what report=duplicates does too.
  const cycles = (Array.isArray(slice.cycles) ? slice.cycles : []).filter((cycle) => prefix === '' || (cycle.members ?? []).some((member) => underPrefix(slice, member, prefix, runtime)));
  const clones = (Array.isArray(slice.clones) ? slice.clones : []).filter(
    (clone) => prefix === '' || underPrefix(slice, clone.a?.path ?? '', prefix, runtime) || underPrefix(slice, clone.b?.path ?? '', prefix, runtime),
  );

  return {
    files: files.length,
    by_language: byLanguage,
    loc: sums.loc,
    rloc: sums.rloc,
    cycles: cycles.length,
    clones: clones.length,
    unmeasured_files: unmeasured,
    analyzers: (slice.meta?.analyzers ?? []).map((analyzer) => ({ id: analyzer.id, status: analyzer.status, reason: analyzer.reason ?? null })),
    scope: prefix === '' ? null : prefix,
  };
}

const VALID_REPORTS = `valid reports: ${REPORTS.join(', ')}`;

// Every file row, in path byte order exactly as metrics.ndjson writes it: no ranking wrapper
// and no computed score, because the rows are the source and the caller can rank them itself.
// `path` narrows it to a prefix.
function allRows(slice, params, runtime) {
  const prefix = normalisePath(slice, params.path, runtime);
  const rows = (Array.isArray(slice.files) ? slice.files : [])
    .filter((file) => underPrefix(slice, file.path, prefix, runtime))
    .map((file) => recordOf(file));
  rows.sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')));
  return { total: rows.length, rows };
}

// The one tool, dispatched by its required `report` argument. Every payload keeps the shape
// it had as a tool of its own, wrapped with `report` so a caller can tell them apart.
function report(slice, args, runtime) {
  const name = args.report;
  if (typeof name !== 'string' || !REPORTS.includes(name)) {
    throw invalidParams(`unknown report: ${typeof name === 'string' ? name : '(missing)'}; ${VALID_REPORTS}`);
  }
  // An argument that the chosen report does not read is refused, so an agent learns the
  // surface instead of silently losing the parameter it meant to use. A report that reads no
  // path at all is the only one that keeps that refusal for `path`: cycles.
  if (name !== 'files' && (args.metric !== undefined || args.n !== undefined)) {
    throw invalidParams(`metric and n apply to report=files, not report=${name}; ${VALID_REPORTS}`);
  }
  if (name === 'cycles' && args.path !== undefined) {
    throw invalidParams(`path does not apply to report=${name}; ${VALID_REPORTS}`);
  }
  if (name === 'file') {
    if (args.path === undefined) throw invalidParams(`report=file needs a path; ${VALID_REPORTS}`);
    return { report: name, ...fileReport(slice, args, runtime) };
  }
  if (name === 'deps') {
    if (args.path === undefined) throw invalidParams(`report=deps needs a path; ${VALID_REPORTS}`);
    return { report: name, ...depsReport(slice, args, runtime) };
  }
  if (name === 'files') return { report: name, ...worstFiles(slice, args, runtime) };
  if (name === 'cycles') return { report: name, ...cyclesPayload(slice, args) };
  if (name === 'duplicates') return { report: name, ...duplicatesPayload(slice, args, runtime) };
  if (name === 'all') return { report: name, ...allRows(slice, args, runtime) };
  return { report: name, ...projectSummary(slice, args, runtime) };
}

function toolCall(slice, id, params, runtime) {
  if (params === null || typeof params !== 'object') throw invalidParams('params must be an object');
  const name = params.name;
  if (typeof name !== 'string') throw invalidParams('a tool call needs a tool name');
  const args = params.arguments ?? {};
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalidParams('arguments must be an object');

  if (name !== 'codetriage') throw Object.assign(new Error(`unknown tool: ${name}`), { rpcCode: -32601 });

  const payload = report(slice, args, runtime);
  return resultFrame(id, { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: false });
}

// Answer one line. Returns a response object, or null when the line needs no answer
// (a notification, or a request without an id).
export function handleLine(slice, line, runtime) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return errorFrame(null, -32700, 'parse error');
  }
  if (message === null || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') {
    return errorFrame(message?.id ?? null, -32600, 'invalid request');
  }
  const method = message.method;
  if (typeof method !== 'string') return errorFrame(message.id ?? null, -32600, 'invalid request: no method');
  if (method === 'notifications/initialized') return null;
  if (!('id' in message)) return null; // a notification we do not answer

  const id = message.id;
  try {
    if (method === 'initialize') {
      const requested = message.params?.protocolVersion;
      const version = PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL;
      return resultFrame(id, { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'codetriage', version: pkg.version } });
    }
    if (method === 'ping') return resultFrame(id, {});
    if (method === 'tools/list') return resultFrame(id, { tools: TOOLS });
    if (method === 'tools/call') return toolCall(slice, id, message.params, runtime);
    return errorFrame(id, -32601, `unknown method: ${method}`);
  } catch (error) {
    if (error && error.rpcCode) return errorFrame(id, error.rpcCode, error.message, error.data);
    return errorFrame(id, -32603, 'internal error');
  }
}

// Wire a slice — or a promise-returning loader for one — to a pair of line streams.
// Resolves when input ends. A loader is what keeps the handshake free: initialize and
// tools/list are answered without it, and only the first tools/call awaits it, once,
// because the loader is memoized here for every later call. It is not preloaded: the
// analysis is synchronous child-process work that freezes the loop for its whole run, so a
// start after the handshake would still swallow the frames a client sends next.
//
// `onFirstAnswer` is the hook for that other synchronous work — the install offer and its
// probes: it runs once, after the answer to the first frame that is not `initialize`, which
// is where every client sends `tools/list`. Firing it after `initialize` itself would put
// its synchronous 150 ms between the two handshake answers and hand it to `tools/list`.
export function serve(source, { input, output, onFirstAnswer, runtime }) {
  const lazy = typeof source === 'function';
  let pending = null;
  const loadSlice = () => {
    pending ??= Promise.resolve().then(source);
    return pending;
  };
  let buffer = '';
  return new Promise((resolve) => {
    let tail = Promise.resolve();
    let announced = false;
    const announce = (method) => {
      if (announced || method === 'initialize' || typeof onFirstAnswer !== 'function') return;
      announced = true;
      try {
        Promise.resolve(onFirstAnswer()).catch(() => {});
      } catch {
        // the hook is non-fatal by contract: a failure must not touch the stream
      }
    };
    const write = (response, method) => {
      if (response === null) return;
      output.write(`${JSON.stringify(response)}\n`);
      announce(method);
    };
    const answer = async (line) => {
      const method = methodOf(line);
      if (!lazy) {
        write(handleLine(source, line, runtime), method);
        return;
      }
      // tools/call is the only method that reads the slice; the rest are protocol-only.
      if (!wantsSlice(line)) {
        write(handleLine(null, line, runtime), method);
        return;
      }
      try {
        write(handleLine(await loadSlice(), line, runtime), method);
      } catch (error) {
        // The server stays alive: the failure is this call's answer, not the stream's end.
        write(errorFrame(idOf(line), -32603, `the analysis failed: ${error?.message ?? String(error)}`), method);
      }
    };
    const emit = (line) => {
      // One answer at a time, so an awaited slice can never reorder two frames.
      tail = tail.then(() => answer(line)).catch(() => {});
    };
    input.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, '');
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') emit(line);
      }
    });
    const finish = () => {
      if (buffer.trim() !== '') emit(buffer);
      buffer = '';
      void tail.then(resolve, resolve);
    };
    input.on('end', finish);
    input.on('error', finish);
  });
}

export default { handleLine, serve, TOOLS };

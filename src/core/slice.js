// The join: the only place the pipeline is assembled. It reads the configuration,
// walks the root, builds the registry over the analyzer list it receives, runs each
// analyzer through the guard in registry order (feeding graph producers' edges to
// the graph consumers), merges the results into one per-file model plus cycles and
// clone pairs, and records the warnings, the analyzer statuses and the ranking.

import { pathToFileURL } from 'node:url';

import { emptyConfig, readConfig } from './config.js';
import { walk } from './files.js';
import { createRegistry } from './registry.js';
import { guard } from './guard.js';
import { rank } from './rank.js';
import { enrichCycleGroup, normaliseEdges } from './graph.js';
import { ConfigError } from '../errors.js';

const FILE_FIELDS = ['loc', 'rloc', 'dup_lines', 'in_cycle', 'complexity', 'logic_complexity', 'max_cx_per_fn', 'long_method'];

function compareBytes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function baseRecord(path, language) {
  const record = { path, language };
  for (const field of FILE_FIELDS) record[field] = null;
  return record;
}

function normalizeCycles(groups, edges) {
  const seen = new Set();
  const out = [];
  for (const group of groups) {
    if (!group || !Array.isArray(group.members)) continue;
    const members = [...new Set(group.members)].sort(compareBytes);
    const key = `${group.kind}:${members.join('\u0000')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // The slice owns the shape of a group: id, members, its own edges and its cuts are
    // derived here from the one edge set, so no analyzer can publish a group the MCP
    // reports would contradict.
    out.push(enrichCycleGroup(group.kind ?? 'module', members, edges));
  }
  out.sort((a, b) => a.members.length - b.members.length || compareBytes(a.members[0] ?? '', b.members[0] ?? ''));
  return out;
}

function normalizeClones(pairs) {
  const seen = new Set();
  const out = [];
  for (const pair of pairs) {
    if (!pair || !pair.a || !pair.b) continue;
    const key = `${pair.a.path}:${pair.a.start}:${pair.b.path}:${pair.b.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(pair);
  }
  out.sort((a, b) => compareBytes(a.a.path, b.a.path) || a.a.start - b.a.start || compareBytes(b.b.path, b.a.path) || a.b.start - b.b.start);
  return out;
}

// Assemble a slice for one root. options: analyzers, config (a path to a config
// file), loadModule (a config-module importer), timeoutMs, onProgress (called with a
// plain-language stage name before each step, so a caller can show that work happens).
export async function slice(runtime, root, options = {}) {
  const absoluteRoot = runtime.resolve ? runtime.resolve(root) : root;
  const onProgress = options.onProgress ?? (() => {});

  onProgress('walking the tree');
  const config = options.config === false ? emptyConfig() : readConfig(runtime, options.config ?? runtime.join(absoluteRoot, 'codetriage.config.json'));

  const candidates = walk(runtime, absoluteRoot, { ignore: config.ignore });
  const files = candidates.map((candidate) => candidate.path);
  const languages = new Map(candidates.map((candidate) => [candidate.path, candidate.language]));
  onProgress(`${files.length} files to analyze`);

  const analyzers = options.analyzers ?? [];

  // Configuration modules are imported once, asynchronously, before the registry
  // (which is synchronous) is built; a module that will not import is E_CONFIG.
  const moduleCache = new Map();
  for (const [id, entry] of Object.entries(config.analyzers)) {
    if (!entry || typeof entry.module !== 'string') continue;
    try {
      moduleCache.set(id, await import(pathToFileURL(runtime.resolve(absoluteRoot, entry.module)).href));
    } catch (error) {
      throw new ConfigError(`the adapter module for ${id} cannot be imported: ${error.message}`);
    }
  }
  const loadModule = options.loadModule ?? ((modulePath, id) => moduleCache.get(id));
  const registry = createRegistry(analyzers, config, { loadModule });

  const context = {
    root: absoluteRoot,
    files,
    languages,
    // An analyzer reads its own configuration entry from here (the duplication
    // analyzer's clone thresholds today), so no adapter id leaks into the core.
    options: { timeoutMs: options.timeoutMs, analyzers: config.analyzers },
    runtime,
    inputs: {},
  };

  const statuses = [];
  const warnings = [];
  const results = new Map();
  const edgeSet = new Set();
  const cycles = [];
  const clones = [];

  for (const analyzer of registry.analyzers) {
    onProgress(analyzer.id);
    const result = await guard(analyzer, context, { timeoutMs: options.timeoutMs });
    results.set(analyzer.id, result);
    statuses.push({ id: analyzer.id, status: result.status, reason: result.reason ?? null });
    if (Array.isArray(result.warnings)) warnings.push(...result.warnings);
    if (Array.isArray(result.edges)) for (const edge of result.edges) edgeSet.add(`${edge[0]}\u0000${edge[1]}`);
    if (Array.isArray(result.cycles)) cycles.push(...result.cycles);
    if (Array.isArray(result.clones)) clones.push(...result.clones);
    if (edgeSet.size > 0) context.inputs.graph = { edges: [...edgeSet].map((key) => key.split('\u0000')) };
  }

  const records = new Map(files.map((file) => [file, baseRecord(file, languages.get(file))]));
  for (const analyzer of registry.analyzers) {
    const result = results.get(analyzer.id);
    if (!result || !result.values) continue;
    for (const [filePath, fieldValues] of Object.entries(result.values)) {
      const record = records.get(filePath);
      if (!record) continue;
      for (const field of analyzer.provides) {
        const value = fieldValues[field];
        if (value === null || value === undefined) continue;
        const owner = registry.ownerOf(field, record.language);
        if (owner && owner !== analyzer.id) continue;
        if (record[field] === null || record[field] === undefined) record[field] = value;
      }
    }
  }

  const fileRecords = [...records.values()].sort((a, b) => compareBytes(a.path, b.path));
  const edges = normaliseEdges([...edgeSet].map((key) => key.split('\u0000')));
  const normalizedCycles = normalizeCycles(cycles, edges);
  const normalizedClones = normalizeClones(clones);
  const ranking = rank({ schema: 'metrics/v1', files: fileRecords });

  // A graph producer that supports a language present among the candidates but is
  // not "ok" means the import graph is missing for that language: cycles are not
  // measured, in_cycle stays null, and the run must not look clean. A producer is an
  // analyzer that owns no field and is not a graph consumer.
  const presentLanguages = new Set(languages.values());
  const statusById = new Map(statuses.map((entry) => [entry.id, entry.status]));
  const graphProducers = registry.analyzers.filter(
    (analyzer) => analyzer.provides.length === 0 && !(Array.isArray(analyzer.requires) && analyzer.requires.includes('graph')),
  );
  const degradedGraphAnalyzers = graphProducers
    .filter((producer) => [...presentLanguages].some((language) => producer.supports(language)) && statusById.get(producer.id) !== 'ok')
    .map((producer) => producer.id);

  return {
    schema: 'metrics/v1',
    // The absolute root the paths are relative to: a consumer that receives a path from a person
    // needs it to turn an absolute or a root-prefixed path back into a repository-relative one.
    root: absoluteRoot,
    files: fileRecords,
    // The import graph beside the records: edges are slice data, never a record field,
    // so metrics/v1 and metrics.ndjson stay exactly as they were.
    edges,
    cycles: normalizedCycles,
    clones: normalizedClones,
    meta: {
      analyzers: statuses,
      warnings,
      ranking: { metric: ranking.metric, weights: ranking.weights, unavailable: ranking.unavailable },
      counts: { files: fileRecords.length, cycles: normalizedCycles.length, clones: normalizedClones.length },
      graphDegraded: degradedGraphAnalyzers.length > 0,
      degradedGraphAnalyzers,
    },
  };
}

// The registry: which analyzers run, for which language, owning which field. It
// receives the analyzer list as an argument and imports no adapter. It refuses a
// conflict before any analyzer runs (E_REGISTRY_CONFLICT) and orders a graph
// consumer after the graph producers.

import { assertAnalyzer, FIELDS } from './analyzer.js';
import { ConfigError, RegistryConflictError } from '../errors.js';

const LANGUAGES = ['typescript', 'javascript', 'vue', 'python'];

function requiresGraph(analyzer) {
  return Array.isArray(analyzer.requires) && analyzer.requires.includes('graph');
}

// Build a registry from an analyzer list and a normalised configuration.
// options.loadModule(path, id) is the only way configuration can add an adapter;
// without it a module entry is E_CONFIG. Returns an immutable-ish descriptor the
// slice and the consumers read.
export function createRegistry(analyzers, config = {}, options = {}) {
  const cfg = config ?? {};
  const configAnalyzers = cfg.analyzers ?? {};
  const configOwner = cfg.owner ?? {};

  const byId = new Map();
  for (const analyzer of analyzers) {
    assertAnalyzer(analyzer);
    if (byId.has(analyzer.id)) {
      throw new ConfigError(`two analyzers share the id: ${analyzer.id}`);
    }
    byId.set(analyzer.id, analyzer);
  }

  const disabled = new Set();
  for (const [id, entry] of Object.entries(configAnalyzers)) {
    if (entry && typeof entry.module === 'string') {
      if (typeof options.loadModule !== 'function') {
        throw new ConfigError(`cannot import the adapter module for ${id}: no module loader is available`);
      }
      const loaded = options.loadModule(entry.module, id);
      const added = assertAnalyzer(loaded?.default ?? loaded);
      if (byId.has(added.id)) {
        throw new ConfigError(`the adapter id ${added.id} is declared twice`);
      }
      byId.set(added.id, added);
    }
    if (entry && entry.enabled === false) disabled.add(id);
  }

  for (const [id, entry] of Object.entries(configAnalyzers)) {
    const hasModule = entry && typeof entry.module === 'string';
    if (!hasModule && !byId.has(id)) {
      throw new ConfigError(`the configuration names an unknown analyzer: ${id}`);
    }
  }

  // Explicit owner references resolve a deliberate overlap and nothing else.
  const owners = new Map();
  for (const [field, id] of Object.entries(configOwner)) {
    if (!FIELDS.includes(field)) {
      throw new ConfigError(`the configuration owns an unknown field: ${field}`);
    }
    const owner = byId.get(id);
    if (!owner) {
      throw new ConfigError(`the configuration names an unknown analyzer as owner of ${field}: ${id}`);
    }
    if (!owner.provides.includes(field)) {
      throw new ConfigError(`the analyzer ${id} does not provide ${field}`);
    }
    owners.set(field, id);
  }

  const enabled = [...byId.values()].filter((analyzer) => !disabled.has(analyzer.id));

  // Collect every (field, language) claim, then resolve or refuse.
  const claims = new Map(); // field -> Map(language -> Set(id))
  for (const analyzer of enabled) {
    for (const language of LANGUAGES) {
      if (!analyzer.supports(language)) continue;
      for (const field of analyzer.provides) {
        if (!claims.has(field)) claims.set(field, new Map());
        const byLanguage = claims.get(field);
        if (!byLanguage.has(language)) byLanguage.set(language, new Set());
        byLanguage.get(language).add(analyzer.id);
      }
    }
  }

  const index = {}; // field -> { language -> id }
  for (const [field, byLanguage] of claims) {
    index[field] = {};
    for (const [language, ids] of byLanguage) {
      if (ids.size > 1) {
        const chosen = owners.get(field);
        if (chosen && ids.has(chosen)) {
          index[field][language] = chosen;
          continue;
        }
        throw new RegistryConflictError(
          `two analyzers claim ${field} for ${language}: ${[...ids].join(', ')}`,
        );
      }
      index[field][language] = [...ids][0];
    }
  }

  // Graph producers (no graph requirement) run before graph consumers.
  const ordered = [...enabled].sort((a, b) => Number(requiresGraph(a)) - Number(requiresGraph(b)));

  return {
    analyzers: ordered,
    index,
    ownerOf(field, language) {
      return index[field]?.[language] ?? null;
    },
    supportsLanguage(language) {
      return ordered.filter((analyzer) => analyzer.supports(language));
    },
    ids() {
      return ordered.map((analyzer) => analyzer.id);
    },
  };
}

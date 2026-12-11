// Reads and validates the optional codetriage.config.json (architecture.md
// § Configuration). Structure and field names are judged here; whether an
// analyzer id exists is judged by the registry, which holds the list.

import { FIELDS } from './analyzer.js';
import { ConfigError } from '../errors.js';

const KEYS = new Set(['include', 'ignore', 'analyzers', 'ranking', 'owner']);
const ANALYZER_KEYS = new Set(['enabled', 'module', 'minTokens', 'minLines']);
const THRESHOLD_KEYS = ['minTokens', 'minLines'];

export function emptyConfig() {
  return { include: [], ignore: [], analyzers: {}, ranking: { weights: {} }, owner: {} };
}

function stringArray(value, key, source) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ConfigError(`${source}: ${key} must be an array of strings`);
  }
  return [...value];
}

function parseAnalyzers(value, source) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(`${source}: analyzers must be an object`);
  }
  const out = {};
  for (const [id, entry] of Object.entries(value)) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ConfigError(`${source}: analyzers.${id} must be an object`);
    }
    for (const key of Object.keys(entry)) {
      if (!ANALYZER_KEYS.has(key)) {
        throw new ConfigError(`${source}: analyzers.${id} names an unknown key: ${key}`);
      }
    }
    if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') {
      throw new ConfigError(`${source}: analyzers.${id}.enabled must be a boolean`);
    }
    if (entry.module !== undefined && typeof entry.module !== 'string') {
      throw new ConfigError(`${source}: analyzers.${id}.module must be a string`);
    }
    out[id] = {};
    if (entry.enabled !== undefined) out[id].enabled = entry.enabled;
    if (entry.module !== undefined) out[id].module = entry.module;
    // The analyzer's own numeric options: a clone threshold today, a positive integer
    // always, so a typo falls to an unknown key and a value of zero or a fraction is
    // refused rather than silently changing what the analyzer reports.
    for (const key of THRESHOLD_KEYS) {
      if (entry[key] === undefined) continue;
      if (!Number.isInteger(entry[key]) || entry[key] < 1) {
        throw new ConfigError(`${source}: analyzers.${id}.${key} must be a positive integer`);
      }
      out[id][key] = entry[key];
    }
  }
  return out;
}

function parseRanking(value, source) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(`${source}: ranking must be an object`);
  }
  for (const key of Object.keys(value)) {
    if (key !== 'weights') throw new ConfigError(`${source}: ranking names an unknown key: ${key}`);
  }
  const weights = {};
  if (value.weights !== undefined) {
    if (value.weights === null || typeof value.weights !== 'object' || Array.isArray(value.weights)) {
      throw new ConfigError(`${source}: ranking.weights must be an object`);
    }
    for (const [field, weight] of Object.entries(value.weights)) {
      if (!FIELDS.includes(field)) {
        throw new ConfigError(`${source}: ranking.weights names an unknown field: ${field}`);
      }
      if (typeof weight !== 'number' || Number.isNaN(weight)) {
        throw new ConfigError(`${source}: ranking.weights.${field} must be a number`);
      }
      weights[field] = weight;
    }
  }
  return { weights };
}

function parseOwner(value, source) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(`${source}: owner must be an object`);
  }
  const out = {};
  for (const [field, id] of Object.entries(value)) {
    if (!FIELDS.includes(field)) {
      throw new ConfigError(`${source}: owner names an unknown field: ${field}`);
    }
    if (typeof id !== 'string' || id === '') {
      throw new ConfigError(`${source}: owner.${field} must name an analyzer id`);
    }
    out[field] = id;
  }
  return out;
}

// Validate a parsed or raw configuration object. Unknown top-level keys, unknown
// metric fields and wrong types are E_CONFIG.
export function normaliseConfig(raw, source = 'codetriage.config.json') {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError(`${source} must contain a JSON object`);
  }
  for (const key of Object.keys(raw)) {
    if (!KEYS.has(key)) throw new ConfigError(`${source} names an unknown key: ${key}`);
  }
  const config = emptyConfig();
  if (raw.include !== undefined) config.include = stringArray(raw.include, 'include', source);
  if (raw.ignore !== undefined) config.ignore = stringArray(raw.ignore, 'ignore', source);
  if (raw.analyzers !== undefined) config.analyzers = parseAnalyzers(raw.analyzers, source);
  if (raw.ranking !== undefined) config.ranking = parseRanking(raw.ranking, source);
  if (raw.owner !== undefined) config.owner = parseOwner(raw.owner, source);
  return config;
}

// Parse configuration text; a JSON fault is E_CONFIG.
export function parseConfig(text, { source = 'codetriage.config.json' } = {}) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`${source} is not valid JSON: ${error.message}`);
  }
  return normaliseConfig(raw, source);
}

// Read the configuration through the runtime port. An absent file is the default
// configuration, not an error; every other read fault propagates.
export function readConfig(runtime, configPath) {
  let text;
  try {
    text = runtime.readText(configPath);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'E_IO')) return emptyConfig();
    throw error;
  }
  return parseConfig(text, { source: configPath });
}

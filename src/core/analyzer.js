// The Analyzer contract (contracts/analyzer.md) and the assertion that refuses a
// malformed analyzer before it can run. The core depends on this shape and on
// nothing else about an adapter.

export const FIELDS = Object.freeze([
  'loc',
  'rloc',
  'dup_lines',
  'in_cycle',
  'complexity',
  'logic_complexity',
  'max_cx_per_fn',
  'long_method',
]);

export const CAPABILITIES = Object.freeze(['graph']);

export const STATUSES = Object.freeze(['ok', 'degraded', 'unavailable', 'failed']);

// A programming fault in an adapter, not a refusal of the tool: it is never an
// E_CONFIG and carries no user-facing exit code.
export class AnalyzerContractError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AnalyzerContractError';
  }
}

// Refuse a malformed analyzer before it runs. Throws an AnalyzerContractError
// naming the first broken part of the contract.
export function assertAnalyzer(analyzer) {
  if (analyzer === null || typeof analyzer !== 'object') {
    throw new AnalyzerContractError('an analyzer must be an object');
  }
  if (typeof analyzer.id !== 'string' || analyzer.id === '') {
    throw new AnalyzerContractError('an analyzer needs a non-empty string id');
  }
  if (!Array.isArray(analyzer.provides) || analyzer.provides.length === 0) {
    throw new AnalyzerContractError(`${analyzer.id} needs a non-empty provides list`);
  }
  for (const field of analyzer.provides) {
    if (!FIELDS.includes(field)) {
      throw new AnalyzerContractError(`${analyzer.id} provides an unknown field: ${field}`);
    }
  }
  if (analyzer.requires !== undefined) {
    if (!Array.isArray(analyzer.requires) || analyzer.requires.some((cap) => !CAPABILITIES.includes(cap))) {
      throw new AnalyzerContractError(`${analyzer.id} requires an unknown capability`);
    }
  }
  if (typeof analyzer.supports !== 'function') {
    throw new AnalyzerContractError(`${analyzer.id} needs a supports function`);
  }
  if (typeof analyzer.run !== 'function') {
    throw new AnalyzerContractError(`${analyzer.id} needs a run function`);
  }
  return analyzer;
}

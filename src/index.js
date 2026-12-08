// The library entry: the one API the two commands shell over. slice(root) creates a
// runtime and assembles the slice; rank and toNdjson are re-exported so a caller
// can rank and serialise without touching the internals.

import { createRuntime } from './core/runtime.js';
import { slice as coreSlice } from './core/slice.js';
import { builtinAnalyzers } from './adapters/index.js';
import { rank } from './core/rank.js';
import { toNdjson } from './core/serialise.js';

export async function slice(root, options = {}) {
  const runtime = options.runtime ?? createRuntime();
  const analyzers = options.analyzers ?? builtinAnalyzers;
  return coreSlice(runtime, root, { ...options, analyzers });
}

export { rank, toNdjson, builtinAnalyzers };
export default { slice, rank, toNdjson };

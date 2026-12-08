// The mcp command: a thin shell that assembles one slice and serves the three
// tools over stdio. Nothing but protocol frames reaches stdout.

import { createRuntime } from '../core/runtime.js';
import { slice as coreSlice } from '../core/slice.js';
import { builtinAnalyzers } from '../adapters/index.js';
import { serve } from '../consumers/mcp.js';

export async function run(options) {
  const target = options.path ?? '.';
  const stdout = options.stdout ?? process.stdout;
  const runtime = createRuntime();
  const assembled = await coreSlice(runtime, target, { config: options.config, analyzers: builtinAnalyzers });
  await serve(assembled, { input: process.stdin, output: stdout });
  return 0;
}

export default run;

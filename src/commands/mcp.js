// The mcp command: a thin shell that assembles one slice and serves the three
// tools over stdio. Nothing but protocol frames reaches stdout; the install offer
// (the same one `slice` makes) writes to stderr.

import { createRuntime } from '../core/runtime.js';
import { slice as coreSlice } from '../core/slice.js';
import { builtinAnalyzers } from '../adapters/index.js';
import { serve } from '../consumers/mcp.js';
import { offerSetup } from '../installer.js';

export async function run(options) {
  const target = options.path ?? '.';
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const runtime = options.runtime ?? createRuntime();

  const startInstall = options.startInstall ?? offerSetup;
  await startInstall({
    runtime,
    platform: options.platform ?? process.platform,
    env: options.env ?? process.env,
    isTTY: options.isTTY ?? Boolean(process.stdin.isTTY),
    stdout: stderr,
    ask: options.ask,
    root: target,
  });

  const assembled = await coreSlice(runtime, target, { config: options.config, analyzers: builtinAnalyzers });
  await serve(assembled, { input: process.stdin, output: stdout });
  return 0;
}

export default run;

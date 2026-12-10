// The mcp command: a thin shell that assembles one slice and serves the three
// tools over stdio. Nothing but protocol frames reaches stdout; the install offer
// (the same one `slice` makes) writes to stderr.
//
// The handshake never waits for the analysis: a client gives up in a second or two,
// and a slice of a real repository takes ten — and the analysis blocks the loop while it
// runs, so it is started by the first tools/call, never earlier. The install offer is
// deferred for the same reason, because its probes are synchronous.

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
  const offer = () =>
    startInstall({
      runtime,
      platform: options.platform ?? process.platform,
      env: options.env ?? process.env,
      isTTY: options.isTTY ?? Boolean(process.stdin.isTTY),
      stdout: stderr,
      ask: options.ask,
      root: target,
    });
  // Deferred to the check phase, which follows the poll that reads the client's first
  // frame: the probes behind the offer run synchronously and would otherwise be paid
  // by initialize.
  setImmediate(() => {
    Promise.resolve(offer()).catch(() => {});
  });

  const assemble = options.assemble ?? (() => coreSlice(runtime, target, { config: options.config, analyzers: builtinAnalyzers }));

  // The loader is handed over unstarted: only the first tools/call starts the analysis, so
  // every frame before it — initialize, notifications/initialized, tools/list — answers
  // while nothing is running.
  await serve(assemble, { input: options.input ?? process.stdin, output: stdout });
  return 0;
}

export default run;

// The slice command: a thin shell over the library. It assembles one slice, writes
// metrics.ndjson and triage.html into --out (created when missing), prints the
// warnings and a summary to stderr, and writes nothing to stdout.

import { createRuntime } from '../core/runtime.js';
import { slice as coreSlice } from '../core/slice.js';
import { builtinAnalyzers } from '../adapters/index.js';
import { toNdjson } from '../core/serialise.js';
import { render } from '../consumers/html.js';

export async function run(options) {
  const target = options.path ?? '.';
  const out = options.out ?? target;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const runtime = createRuntime();

  const started = process.hrtime.bigint();
  const assembled = await coreSlice(runtime, target, { config: options.config, analyzers: builtinAnalyzers });

  for (const warning of assembled.meta.warnings) stderr.write(`${warning}\n`);

  runtime.mkdirp(out);
  runtime.writeText(runtime.join(out, 'metrics.ndjson'), toNdjson(assembled));
  runtime.writeText(runtime.join(out, 'triage.html'), render(assembled));

  const { files, cycles, clones } = assembled.meta.counts;
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  stderr.write(`${files} files, ${cycles} cycles, ${clones} clone pairs written to ${out} in ${elapsedMs.toFixed(0)} ms\n`);
  if (stdout) {
    // slice writes nothing to stdout so it pipes cleanly; nothing to do.
  }
  return 0;
}

export default run;

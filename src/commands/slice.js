// The slice command: a thin shell over the library. It assembles one slice, writes
// metrics.ndjson and triage.html into --out (created when missing), prints the
// warnings and a summary to stderr, and writes nothing to stdout. A degraded import
// graph (a graph producer that is not healthy for a language present) does not look
// clean: the command still writes the artifacts but exits non-zero unless
// --allow-degraded is passed.

import { createRuntime } from '../core/runtime.js';
import { slice as coreSlice } from '../core/slice.js';
import { builtinAnalyzers } from '../adapters/index.js';
import { toNdjson } from '../core/serialise.js';
import { render } from '../consumers/html.js';

export async function run(options) {
  const target = options.path ?? '.';
  const out = options.out ?? target;
  const stderr = options.stderr ?? process.stderr;
  const runtime = createRuntime();
  const analyzers = options.analyzers ?? builtinAnalyzers;

  const started = process.hrtime.bigint();
  const assembled = await coreSlice(runtime, target, { config: options.config, analyzers });

  for (const warning of assembled.meta.warnings) stderr.write(`${warning}\n`);

  const degraded = assembled.meta.graphDegraded === true;
  if (degraded) {
    const names = (assembled.meta.degradedGraphAnalyzers ?? []).join(', ');
    stderr.write(
      `the import graph is degraded (${names}): cycles are not measured${options.allowDegraded ? '' : '; pass --allow-degraded to accept'}\n`,
    );
  }

  runtime.mkdirp(out);
  runtime.writeText(runtime.join(out, 'metrics.ndjson'), toNdjson(assembled));
  runtime.writeText(runtime.join(out, 'triage.html'), render(assembled));

  const { files, cycles, clones } = assembled.meta.counts;
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  stderr.write(`${files} files, ${cycles} cycles, ${clones} clone pairs written to ${out} in ${elapsedMs.toFixed(0)} ms\n`);

  return degraded && !options.allowDegraded ? 1 : 0;
}

export default run;

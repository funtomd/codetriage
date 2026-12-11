// The slice command: a thin shell over the library. It assembles one slice, writes
// metrics.ndjson and triage.html into --out (created when missing), prints the
// warnings and a summary to stderr, and writes nothing to stdout. A degraded import
// graph (a graph producer that is not healthy for a language present) does not look
// clean: the command still writes the artifacts but exits non-zero unless
// --allow-degraded is passed. On a terminal one line per stage goes to stderr while the
// slice runs, because a run over a large repository is a minute of silence otherwise.

import { createRuntime } from '../core/runtime.js';
import { slice as coreSlice } from '../core/slice.js';
import { builtinAnalyzers } from '../adapters/index.js';
import { toNdjson } from '../core/serialise.js';
import { render } from '../consumers/html.js';
import { offerSetup } from '../installer.js';

// A slice of a real repository is minutes of work with nothing to say, and a run that
// prints nothing reads as a hang. On a terminal each stage goes to stderr as it starts,
// with the seconds since the run began; a non-TTY run stays silent, as it always was.
function reporter(stderr, started) {
  if (stderr?.isTTY !== true) return () => {};
  return (stage) => {
    const seconds = (Number(process.hrtime.bigint() - started) / 1e9).toFixed(0);
    stderr.write(`codetriage: ${stage} … ${seconds}s\n`);
  };
}

export async function run(options) {
  const target = options.path ?? '.';
  const out = options.out ?? target;
  const stderr = options.stderr ?? process.stderr;
  const runtime = options.runtime ?? createRuntime();
  const analyzers = options.analyzers ?? builtinAnalyzers;

  // The install offer lives here, not only in postinstall: current npm does not run
  // install scripts, so a first run is the first moment we can ask.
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

  const started = process.hrtime.bigint();
  const report = reporter(stderr, started);
  const assembled = await coreSlice(runtime, target, { config: options.config, analyzers, onProgress: report });

  for (const warning of assembled.meta.warnings) stderr.write(`${warning}\n`);

  const degraded = assembled.meta.graphDegraded === true;
  if (degraded) {
    const names = (assembled.meta.degradedGraphAnalyzers ?? []).join(', ');
    stderr.write(
      `the import graph is degraded (${names}): cycles are not measured${options.allowDegraded ? '' : '; pass --allow-degraded to accept'}\n`,
    );
  }

  runtime.mkdirp(out);
  report('writing the artifacts');
  runtime.writeText(runtime.join(out, 'metrics.ndjson'), toNdjson(assembled));
  runtime.writeText(runtime.join(out, 'triage.html'), render(assembled));

  const { files, cycles, clones } = assembled.meta.counts;
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  stderr.write(`${files} files, ${cycles} cycles, ${clones} clone pairs written to ${out} in ${elapsedMs.toFixed(0)} ms\n`);

  return degraded && !options.allowDegraded ? 1 : 0;
}

export default run;

// The slice command: a thin shell over the library. It assembles one slice, writes
// metrics.ndjson, triage.html and report.md into --out (created when missing), gives that
// directory a `*` .gitignore so it keeps itself out of git, prints the warnings and a
// summary to stderr, and writes nothing to stdout. A degraded import
// graph (a graph producer that is not healthy for a language present) does not look
// clean: the command still writes the artifacts but exits non-zero unless
// --allow-degraded is passed. On a terminal a preloader spins while the slice runs and
// names the stage it is on, because a run over a large repository is a minute of silence
// otherwise; a piped or redirected run writes nothing but the warnings and the summary.

import { createRuntime } from '../core/runtime.js';
import { slice as coreSlice } from '../core/slice.js';
import { builtinAnalyzers } from '../adapters/index.js';
import { toNdjson } from '../core/serialise.js';
import { render } from '../consumers/html.js';
import { renderReport } from '../consumers/report-md.js';
import { offerSetup } from '../installer.js';
import { startSpinner } from '../spinner.js';

// Where the artifacts go when --out is absent: inside the invocation directory, so a bare
// `codetriage slice` never scatters files through the repository root.
const DEFAULT_OUT = '.codetriage';

export async function run(options) {
  const target = options.path ?? '.';
  const stderr = options.stderr ?? process.stderr;
  const runtime = options.runtime ?? createRuntime();
  // The default keeps the artifacts out of the repository root: one directory of their
  // own, beside where the command was invoked. --out still overrides it verbatim.
  const cwd = options.cwd ?? process.cwd();
  const out = options.out ?? runtime.join(cwd, DEFAULT_OUT);
  const writtenTo = options.out ?? DEFAULT_OUT;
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
  const spinner = (options.spinner ?? startSpinner)();
  let assembled;
  try {
    assembled = await coreSlice(runtime, target, { config: options.config, analyzers, onProgress: (stage) => spinner.stage(stage) });
    spinner.stage('writing the artifacts');
    runtime.mkdirp(out);
    // An agent runs slice itself, often inside someone's repository, so the directory
    // ignores itself: a fresh `.codetriage/` never shows up in their `git status` and
    // their own .gitignore is not edited. A file that is already there is the person's
    // own and is never overwritten.
    const ignore = runtime.join(out, '.gitignore');
    if (!runtime.exists(ignore)) runtime.writeText(ignore, '*\n');
    runtime.writeText(runtime.join(out, 'metrics.ndjson'), toNdjson(assembled));
    // One page for the human: the picture and the tables behind it, in one document.
    runtime.writeText(runtime.join(out, 'triage.html'), render(assembled));
    // And the tables on their own, for an agent to show without reading anything first.
    runtime.writeText(runtime.join(out, 'report.md'), renderReport(assembled));
  } finally {
    await spinner.stop();
  }

  for (const warning of assembled.meta.warnings) stderr.write(`${warning}\n`);

  const degraded = assembled.meta.graphDegraded === true;
  if (degraded) {
    const names = (assembled.meta.degradedGraphAnalyzers ?? []).join(', ');
    stderr.write(
      `the import graph is degraded (${names}): cycles are not measured${options.allowDegraded ? '' : '; pass --allow-degraded to accept'}\n`,
    );
  }

  const { files, cycles, clones } = assembled.meta.counts;
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  stderr.write(`${files} files, ${cycles} cycles, ${clones} clone pairs written to ${writtenTo} in ${elapsedMs.toFixed(0)} ms\n`);

  return degraded && !options.allowDegraded ? 1 : 0;
}

export default run;

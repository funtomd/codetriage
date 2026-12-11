// `codetriage setup`: reruns the interactive installer by hand, for when the
// postinstall script was skipped (`--ignore-scripts`), ran in CI, or the question was
// declined. Same flow; it still asks on a TTY — including which detected agents should
// get the MCP server — and never runs sudo.

import { createRuntime } from '../core/runtime.js';
import { runInstaller, askYesNo } from '../installer.js';

export async function run(options = {}) {
  const runtime = options.runtime ?? createRuntime();
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const env = options.env ?? process.env;
  const isTTY = options.isTTY ?? Boolean(process.stdin.isTTY);
  const platform = options.platform ?? process.platform;
  const root = options.path ?? '.';
  const consent = options.ask ?? ((question) => askYesNo(question, stdout));
  await runInstaller({
    runtime,
    platform,
    env,
    isTTY,
    stdout,
    stderr,
    ask: consent,
    root,
    managers: options.managers,
    // `--agents` narrows the selection and skips the question; otherwise the run asks on a TTY.
    agents: options.agents ?? true,
    // `--adopt-assets` records the files already on disk instead of reporting them as unrecorded.
    adoptAssets: options.adoptAssets === true,
    select: options.select,
    stdin: options.stdin ?? process.stdin,
    home: options.home,
  });
  return 0;
}

export default run;

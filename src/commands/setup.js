// `codetriage setup`: reruns the interactive installer by hand, for when the
// postinstall script was skipped (`--ignore-scripts`), ran in CI, or the question was
// declined. Same flow; it still asks on a TTY and never runs sudo.

import { createRuntime } from '../core/runtime.js';
import { runInstaller, askYesNo } from '../installer.js';

export async function run(options = {}) {
  const runtime = options.runtime ?? createRuntime();
  const stdout = options.stdout ?? process.stdout;
  const env = options.env ?? process.env;
  const isTTY = options.isTTY ?? Boolean(process.stdin.isTTY);
  const platform = options.platform ?? process.platform;
  const root = options.path ?? '.';
  const consent = options.ask ?? ((question) => askYesNo(question, stdout));
  await runInstaller({ runtime, platform, env, isTTY, stdout, ask: consent, root, managers: options.managers, agents: true, home: options.home });
  return 0;
}

export default run;

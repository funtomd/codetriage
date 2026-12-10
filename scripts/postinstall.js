// The install script (npm postinstall): an opportunistic hook — npm 11.19 and later do
// not run install scripts unless they are approved, so the same offer is also made on
// the first `slice`/`mcp` run (see `offerSetup`). It runs the interactive installer:
// verify the npm analyzers, then ask (on a TTY, not CI) before installing Python and
// lizard. It is idempotent, never prompts in CI or without a TTY, never runs sudo, and
// always exits 0. CODETRIAGE_SKIP_SETUP=1 skips it.

import { pathToFileURL } from 'node:url';

import { createRuntime } from '../src/core/runtime.js';
import { runInstaller, askYesNo } from '../src/installer.js';

export async function postinstall({ env = process.env, runtime = createRuntime(), root = process.cwd(), stdout = process.stdout, stdin = process.stdin, isTTY = Boolean(process.stdin.isTTY), platform = process.platform, ask } = {}) {
  if (env.CODETRIAGE_SKIP_SETUP === '1') return 0;
  try {
    const consent = ask ?? ((question) => askYesNo(question, stdout));
    await runInstaller({ runtime, platform, env, isTTY, stdout, stdin, ask: consent, root, agents: true });
  } catch {
    // a postinstall that throws would fail the install; this one never does
  }
  return 0;
}

const invokedAsScript = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (invokedAsScript) {
  try {
    await postinstall();
  } catch {
    // never fail the install
  }
  process.exitCode = 0;
}

export default postinstall;

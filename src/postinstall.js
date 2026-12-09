// The postinstall probe: detection only. When Python or lizard is missing it prints
// one line and points at `codetriage setup`. It never prompts, never installs, never
// writes to disk and never exits non-zero — a postinstall that blocks breaks CI.

import { pathToFileURL } from 'node:url';

import { createRuntime } from './core/runtime.js';
import { findPython, hasLizard } from './tools.js';

export function missingLine(runtime, root) {
  const python = findPython(runtime, root);
  if (!python) {
    return 'codetriage: Python 3 not found — complexity metrics disabled. Run "npx codetriage setup" to enable.';
  }
  if (!hasLizard(runtime, python, root)) {
    return 'codetriage: lizard not installed — complexity metrics disabled. Run "npx codetriage setup" to enable.';
  }
  return null;
}

export function postinstall(runtime = createRuntime(), root = process.cwd(), stdout = process.stdout) {
  try {
    const line = missingLine(runtime, root);
    if (line) stdout.write(`${line}\n`);
  } catch {
    // a postinstall probe must never fail the install
  }
  return 0;
}

const invokedAsScript = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (invokedAsScript) postinstall();

export default postinstall;

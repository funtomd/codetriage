// `codetriage doctor`: a read-only report of which analyzers are present, what each
// enables, and the exact command that supplies a missing one. Exit 0 always.

import { createRuntime } from '../core/runtime.js';
import { findPython, hasLizard, hasNodeTool, installHint } from '../tools.js';

export function doctorRows(runtime, root) {
  const python = findPython(runtime, root);
  return [
    { tool: 'dependency-cruiser', provides: 'import graph, cycles', present: hasNodeTool(runtime, root, 'depcruise'), install: installHint('dependency-cruiser') },
    { tool: 'jscpd', provides: 'duplicated lines, clone pairs', present: hasNodeTool(runtime, root, 'jscpd'), install: installHint('jscpd') },
    { tool: 'Python 3', provides: 'runs lizard and the Python import scan', present: python !== null, install: installHint('python') },
    { tool: 'lizard', provides: 'cyclomatic and cognitive complexity', present: hasLizard(runtime, python, root), install: installHint('lizard') },
  ];
}

export async function run(options = {}) {
  const runtime = options.runtime ?? createRuntime();
  const root = options.path ?? '.';
  const stdout = options.stdout ?? process.stdout;
  for (const row of doctorRows(runtime, root)) {
    const state = row.present ? 'present' : `missing — run: ${row.install}`;
    stdout.write(`${row.present ? 'OK ' : 'MISS'} ${row.tool} — ${row.provides} — ${state}\n`);
  }
  return 0;
}

export default run;

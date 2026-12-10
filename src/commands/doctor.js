// `codetriage doctor`: a read-only truth table of each analyzer — whether it resolved,
// which fields it enables, and the remediation when it did not. Exit 0 always. The
// remediations point at our own actions (reinstall the package, run `codetriage setup`),
// never at a tool-install command the user must type.

import { createRuntime } from '../core/runtime.js';
import { findPython, hasLizard } from '../tools.js';
import { analyzerResolves } from '../installer.js';
import { agentRows } from '../integrations.js';

// `options.home` lets a test point the agent rows at a fake home; the runtime carries the real one.
export function doctorRows(runtime, root, options = {}) {
  const python = findPython(runtime, root);
  return [
    { tool: 'dependency-cruiser', provides: 'import graph, cycles', present: analyzerResolves(runtime, root, 'depcruise'), remediation: 'reinstall @funtomd/codetriage if this persists' },
    { tool: 'jscpd', provides: 'duplicated lines, clone pairs', present: analyzerResolves(runtime, root, 'jscpd'), remediation: 'reinstall @funtomd/codetriage if this persists' },
    { tool: 'Python 3', provides: 'runs lizard and the Python import scan', present: python !== null, remediation: 'a system prerequisite for complexity' },
    { tool: 'lizard', provides: 'cyclomatic and cognitive complexity', present: hasLizard(runtime, python, root), remediation: 'codetriage setup installs it' },
    ...agentRows(runtime, { home: options.home, env: options.env ?? process.env }),
  ];
}

export async function run(options = {}) {
  const runtime = options.runtime ?? createRuntime();
  const root = options.path ?? '.';
  const stdout = options.stdout ?? process.stdout;
  for (const row of doctorRows(runtime, root, { home: options.home, env: options.env })) {
    const state = row.present ? 'present' : `missing — ${row.remediation}`;
    stdout.write(`${row.present ? 'OK  ' : 'MISS'} ${row.tool} — ${row.provides} — ${state}\n`);
  }
  return 0;
}

export default run;

// `codetriage setup`: the only command that installs anything. It detects Python
// and lizard, and installs lizard with pip only on explicit consent. It never
// prompts when stdin is not a TTY (that is what hangs CI in other packages).

import { createRuntime } from '../core/runtime.js';
import { findPython, hasLizard, installHint } from '../tools.js';

export function setupCommand(interpreter) {
  return `${interpreter.file} ${[...interpreter.prefix, '-m', 'pip', 'install', '--user', 'lizard'].join(' ')}`.trim();
}

async function ask(question, stdout) {
  const readline = await import('node:readline');
  const interface_ = readline.createInterface({ input: process.stdin, output: stdout });
  return new Promise((resolve) => {
    interface_.question(question, (answer) => {
      interface_.close();
      resolve(answer);
    });
  });
}

export async function run(options = {}) {
  const runtime = options.runtime ?? createRuntime();
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const env = options.env ?? process.env;
  const isTTY = options.isTTY ?? Boolean(process.stdin.isTTY);
  const cwd = options.path ?? '.';

  const interpreter = findPython(runtime, cwd);
  if (!interpreter) {
    stderr.write(`codetriage: Python 3 is required. ${installHint('python')}\n`);
    return 2;
  }
  if (hasLizard(runtime, interpreter, cwd)) {
    stdout.write('codetriage: lizard is already installed.\n');
    return 0;
  }

  const command = setupCommand(interpreter);

  // Non-interactive: print the command, run nothing, exit 0.
  if (env.CODETRIAGE_NO_PROMPT === '1' || (!isTTY && env.CODETRIAGE_AUTOINSTALL !== '1')) {
    stdout.write(`codetriage: lizard is not installed. Run:\n  ${command}\n`);
    return 0;
  }

  // Interactive TTY: ask only here.
  if (env.CODETRIAGE_AUTOINSTALL !== '1') {
    const answer = await ask('Install lizard with pip now? [y/N] ', stdout);
    if (!/^y(es)?$/i.test(answer.trim())) {
      stderr.write('codetriage: declined; the complexity fields stay null.\n');
      return 2;
    }
  }

  const result = runtime.execFile(interpreter.file, [...interpreter.prefix, '-m', 'pip', 'install', '--user', 'lizard'], { cwd });
  if (result.status === 0 && hasLizard(runtime, interpreter, cwd)) {
    stdout.write('codetriage: lizard installed.\n');
    return 0;
  }
  const output = String(result.stderr || result.stdout || '');
  if (/externally.managed|externally-managed-environment|PEP ?668/i.test(output)) {
    stderr.write('codetriage: pip refused to install into an externally-managed Python. Use a virtual environment, or install lizard with --user in an environment that permits it.\n');
  } else {
    const first = output.split('\n').map((line) => line.trim()).find(Boolean) ?? 'unknown error';
    stderr.write(`codetriage: lizard installation failed: ${first}\n`);
  }
  return 2;
}

export default run;

// The interactive installer shared by the postinstall script and `codetriage setup`.
// It reports the two npm analyzers, then — for Python and lizard — shows what is
// missing and what will run, asks only on a TTY outside CI, and installs on consent:
// Python via the platform package manager (or prints the python.org URL), then lizard
// via pip --user. It never runs sudo, never blocks a build, and always exits 0.

import { fileURLToPath } from 'node:url';

import { findPython, hasLizard } from './tools.js';

const PACKAGE_ROOT = fileURLToPath(new URL('../', import.meta.url));

export const NPM_ANALYZERS = Object.freeze([
  { label: 'dependency-cruiser', bin: 'depcruise' },
  { label: 'jscpd', bin: 'jscpd' },
]);

export const DISABLED_FIELDS = Object.freeze(['complexity', 'logic_complexity', 'max_cx_per_fn', 'long_method']);

export function pipInstallArgs(interpreter) {
  return [...interpreter.prefix, '-m', 'pip', 'install', '--user', '--disable-pip-version-check', 'lizard'];
}

export function pipCommand(interpreter) {
  const py = interpreter ? [interpreter.file, ...interpreter.prefix] : ['python'];
  return [...py, '-m', 'pip', 'install', '--user', '--disable-pip-version-check', 'lizard'].join(' ');
}

// Whether one npm analyzer resolved. The analyzers are our own dependencies, so our
// package's .bin is the first place to look (the operand may be a scanned repository
// that has nothing installed), then the root's own .bin, then the executable path.
export function analyzerResolves(runtime, root, bin) {
  const windows = runtime.sep === '\\';
  const name = windows ? `${bin}.cmd` : bin;
  for (const base of [PACKAGE_ROOT, root]) {
    const local = runtime.join(base, 'node_modules', '.bin', name);
    if (!runtime.exists(local)) continue;
    try {
      if (runtime.execFile(local, ['--version']).status === 0) return true;
    } catch {
      // fall through to the next place
    }
  }
  try {
    return runtime.execFile(windows ? 'where' : 'which', [name]).status === 0;
  } catch {
    return false;
  }
}

// The Python install command for a platform, given which package managers exist.
// `run` is set only when the command needs no elevation; an elevated (Linux) or
// absent manager yields a print-only plan. Pure, so the selector is testable.
export function selectPythonInstall(platform, managers = {}) {
  if (platform === 'win32') {
    if (managers.winget) {
      return {
        command: 'winget install --id Python.Python.3.12 -e --source winget --accept-package-agreements --accept-source-agreements',
        run: ['winget', ['install', '--id', 'Python.Python.3.12', '-e', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements']],
        cost: '~50 MB download, a minute or two',
      };
    }
    return { command: 'https://www.python.org/downloads/windows/', run: null, cost: 'the python.org installer' };
  }
  if (platform === 'darwin') {
    if (managers.brew) return { command: 'brew install python', run: ['brew', ['install', 'python']], cost: '~50 MB download, a minute or two' };
    return { command: 'https://www.python.org/downloads/macos/', run: null, cost: 'the python.org installer' };
  }
  if (managers.apt) return { command: 'sudo apt-get install -y python3 python3-pip', run: null, cost: 'needs elevation — this script never runs sudo' };
  if (managers.dnf) return { command: 'sudo dnf install -y python3 python3-pip', run: null, cost: 'needs elevation — this script never runs sudo' };
  if (managers.pacman) return { command: 'sudo pacman -S python python-pip', run: null, cost: 'needs elevation — this script never runs sudo' };
  return { command: 'your distribution package manager for python3', run: null, cost: 'needs elevation' };
}

function existsOnPath(runtime, name) {
  try {
    return runtime.execFile(runtime.sep === '\\' ? 'where' : 'which', [name]).status === 0;
  } catch {
    return false;
  }
}

export function detectManagers(runtime, platform) {
  if (platform === 'win32') return { winget: existsOnPath(runtime, 'winget') };
  if (platform === 'darwin') return { brew: existsOnPath(runtime, 'brew') };
  return {
    apt: existsOnPath(runtime, 'apt-get') || existsOnPath(runtime, 'apt'),
    dnf: existsOnPath(runtime, 'dnf'),
    pacman: existsOnPath(runtime, 'pacman'),
  };
}

// Read one yes/no answer from a TTY. Default is yes (empty answer).
export async function askYesNo(question, stdout) {
  const readline = await import('node:readline');
  const interface_ = readline.createInterface({ input: process.stdin, output: stdout });
  return new Promise((resolve) => {
    interface_.question(question, (answer) => {
      interface_.close();
      resolve(!/^n(o)?$/i.test(String(answer).trim()));
    });
  });
}

// Run the installer. Prints as it goes to `stdout`; `ask` resolves the consent (the
// caller supplies a readline-backed one on a TTY, a fake in tests). Returns 0 always.
export async function runInstaller({ runtime, platform, env = {}, isTTY = false, stdout, ask, root = '.', managers } = {}) {
  const write = (line) => stdout.write(`codetriage: ${line}\n`);

  for (const { label, bin } of NPM_ANALYZERS) {
    write(analyzerResolves(runtime, root, bin) ? `${label}: present` : `${label}: did not resolve — the install may be incomplete`);
  }

  const python = findPython(runtime, root);
  const lizard = hasLizard(runtime, python, root);
  if (python && lizard) {
    write('lizard: present');
    return 0;
  }

  const needPython = python === null;
  const managerSet = managers ?? detectManagers(runtime, platform);
  const plan = needPython ? selectPythonInstall(platform, managerSet) : null;

  write(`missing: ${needPython ? 'Python 3 (needed by lizard)' : 'lizard'} — disables: ${DISABLED_FIELDS.join(', ')}`);
  if (needPython) write(`about to run: ${plan.command} (${plan.cost})`);
  write(`about to run: ${pipCommand(python)} (a few seconds)`);

  const autoYes = env.CODETRIAGE_YES === '1';
  const interactive = isTTY && env.CI !== 'true';
  if (!interactive && !autoYes) {
    write('not installing (CI / non-interactive) — complexity metrics stay null');
    return 0;
  }
  if (!autoYes) {
    const yes = await ask('Install now? [Y/n] ');
    if (!yes) {
      write('declined — complexity metrics stay null; the rest of codetriage works');
      return 0;
    }
  }

  if (needPython) {
    if (!plan.run) {
      write(`Python not installed here — run it yourself: ${plan.command} (this script never runs sudo)`);
      return 0;
    }
    const installed = runtime.execFile(plan.run[0], plan.run[1]);
    if (installed.status !== 0) {
      write(`Python install failed (${plan.command}) — install it from ${plan.command.startsWith('http') ? plan.command : 'https://www.python.org/downloads/'}`);
      return 0;
    }
  }

  const resolvedPython = findPython(runtime, root);
  if (!resolvedPython) {
    write('Python still not found after install — complexity metrics stay null');
    return 0;
  }

  if (!hasLizard(runtime, resolvedPython, root)) {
    const result = runtime.execFile(resolvedPython.file, pipInstallArgs(resolvedPython), { cwd: root });
    if (result.status !== 0 || !hasLizard(runtime, resolvedPython, root)) {
      const output = String(result.stderr || result.stdout || '');
      if (/externally.managed|externally-managed-environment|PEP ?668/i.test(output)) {
        write('lizard: pip refused (externally managed) — install it with --user in a virtual environment, or run "codetriage setup"');
      } else {
        const first = output.split('\n').map((line) => line.trim()).find(Boolean) ?? 'pip failed';
        write(`lizard: not installed — ${first}`);
      }
      return 0;
    }
  }

  write('done: Python and lizard are ready — complexity metrics are enabled');
  return 0;
}

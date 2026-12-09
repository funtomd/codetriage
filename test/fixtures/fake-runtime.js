// A hand-written runtime port for the detection / adapter / command tests. It routes
// execFile by command shape so a test can model "python present or not", "lizard
// present or not", the lizard CSV run, and pip, without touching the network.

import path from 'node:path';

export function makeRuntime(options = {}) {
  const python = options.python ?? {}; // file -> exit status for `--version`
  const lizard = options.lizard ?? false; // whether `-m lizard --version` answers 0
  const lizardRuns = options.lizardRuns ?? {}; // language -> { status, stdout, stderr }
  const pip = options.pip ?? { status: 0, stdout: '', stderr: '' };
  const exists = options.exists ?? (() => false);
  const where = options.where ?? false;
  const calls = [];

  return {
    sep: '\\',
    calls,
    join: (...parts) => path.join(...parts),
    dirname: (target) => path.dirname(target),
    resolve: (target) => path.resolve(target),
    realpath: (target) => target,
    exists,
    readText: options.readText ?? (() => ''),
    remove: () => {},
    mkdtemp: () => 'TMP',
    writeText: () => {},
    mkdirp: () => {},
    execFile(file, args = []) {
      calls.push(`${file} ${args.join(' ')}`);
      if (file === 'where' || file === 'which') {
        return { status: where ? 0 : 1, stdout: where ? 'C:/bin/tool.cmd' : '', stderr: '' };
      }
      const last = args[args.length - 1];
      if (last === '--version' && !args.includes('lizard')) {
        const status = Object.prototype.hasOwnProperty.call(python, file) ? python[file] : 1;
        return { status, stdout: status === 0 ? 'Python 3' : '', stderr: status === 0 ? '' : 'not found' };
      }
      if (args.includes('lizard') && args.includes('--version')) {
        return { status: lizard ? 0 : 1, stdout: lizard ? 'lizard 1' : '', stderr: lizard ? '' : "No module named lizard" };
      }
      if (args.includes('-Ecognitive')) {
        const languageIndex = args.indexOf('-l');
        const language = languageIndex === -1 ? null : args[languageIndex + 1];
        const run = lizardRuns[language] ?? { status: 0, stdout: '', stderr: '' };
        return { status: run.status ?? 0, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
      }
      if (args.includes('pip')) {
        return pip;
      }
      return { status: 0, stdout: '', stderr: '' };
    },
  };
}

// A hand-written runtime port for the detection / installer / adapter tests. It routes
// execFile by command shape so a test models Python present or not, lizard present or
// not, a package-manager install, and pip — with no network and no real process.
//   python            : file -> `--version` exit status map
//   installMakesPython: a winget/brew/apt run makes `py -3` answer afterwards
//   pipThenLizard     : a pip run makes `-m lizard --version` answer afterwards

import path from 'node:path';

const MANAGERS = new Set(['winget', 'brew', 'apt-get', 'apt', 'dnf', 'pacman']);

export function makeRuntime(options = {}) {
  const pythonState = { ...(options.python ?? {}) };
  let lizardState = options.lizard ?? false;
  const lizardRuns = options.lizardRuns ?? {};
  const pip = options.pip ?? { status: 0, stdout: '', stderr: '' };
  const exists = options.exists ?? (() => false);
  const where = options.where ?? false;
  const stat = options.stat ?? (() => ({ size: 1, directory: false, file: true }));
  const calls = [];

  return {
    sep: '\\',
    calls,
    join: (...parts) => path.join(...parts),
    dirname: (target) => path.dirname(target),
    resolve: (target) => path.resolve(target),
    realpath: (target) => target,
    exists,
    stat,
    readText: options.readText ?? (() => ''),
    remove: () => {},
    mkdtemp: () => 'TMP',
    cacheDir: () => options.cacheDir ?? 'C:/cache/codetriage',
    writeText: options.writeText ?? (() => {}),
    mkdirp: () => {},
    execFile(file, args = []) {
      calls.push(`${file} ${args.join(' ')}`);
      if (file === 'where' || file === 'which') {
        const output = typeof where === 'string' ? where : `C:/bin/${args[0]}`;
        return { status: where ? 0 : 1, stdout: where ? output : '', stderr: '' };
      }
      if (MANAGERS.has(file)) {
        if (options.installMakesPython) pythonState.py = 0;
        return options.manager ?? { status: 0, stdout: '', stderr: '' };
      }
      if (args.includes('pip')) {
        if (options.pipThenLizard) lizardState = true;
        return pip;
      }
      const last = args[args.length - 1];
      if (last === '--version' && !args.includes('lizard')) {
        // A resolved path is matched by its base name so `where` output stays usable
        const base = path.basename(file, path.extname(file));
        const known = Object.prototype.hasOwnProperty.call(pythonState, file) ? file : Object.prototype.hasOwnProperty.call(pythonState, base) ? base : null;
        const status = known === null ? 1 : pythonState[known];
        return { status, stdout: status === 0 ? 'Python 3' : '', stderr: status === 0 ? '' : 'not found' };
      }
      if (args.includes('lizard') && args.includes('--version')) {
        return { status: lizardState ? 0 : 1, stdout: lizardState ? 'lizard 1' : '', stderr: lizardState ? '' : 'No module named lizard' };
      }
      if (args.includes('-Ecognitive')) {
        if (typeof options.lizardRun === 'function') {
          const custom = options.lizardRun(args);
          if (custom) return { status: custom.status ?? 0, stdout: custom.stdout ?? '', stderr: custom.stderr ?? '' };
        }
        const languageIndex = args.indexOf('-l');
        const language = languageIndex === -1 ? null : args[languageIndex + 1];
        const run = (language === null ? lizardRuns.all : lizardRuns[language]) ?? { status: 0, stdout: '', stderr: '' };
        return { status: run.status ?? 0, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
      }
      return { status: 0, stdout: '', stderr: '' };
    },
  };
}

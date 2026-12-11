// A hand-written runtime port for the detection / installer / adapter tests. It routes
// execFile by command shape so a test models Python present or not, lizard present or
// not, a package-manager install, and pip — with no network and no real process.
//   python            : file -> `--version` exit status map
//   installMakesPython: a winget/brew/apt run makes `py -3` answer afterwards
//   pipThenLizard     : a pip run makes `-m lizard --version` answer afterwards

import path from 'node:path';

const MANAGERS = new Set(['winget', 'brew', 'apt-get', 'apt', 'dnf', 'pacman']);
const AGENT_CLIS = new Set(['opencode', 'claude', 'codex']);

export function makeRuntime(options = {}) {
  const pythonState = { ...(options.python ?? {}) };
  let lizardState = options.lizard ?? false;
  const lizardRuns = options.lizardRuns ?? {};
  const pip = options.pip ?? { status: 0, stdout: '', stderr: '' };
  const exists = options.exists ?? (() => false);
  const where = options.where ?? false;
  const agentState = { ...(options.agents ?? {}) };
  const stat = options.stat ?? (() => ({ size: 1, directory: false, file: true }));
  const execThrows = options.execThrows ?? (() => false);
  const calls = [];
  const OPENCODE_CONFIG = /[\\/]\.config[\\/]opencode[\\/]opencode\.jsonc$/;
  const opencodeConfigured = () => (agentState.opencode ?? 'absent') !== 'absent';

  return {
    sep: '\\',
    calls,
    join: (...parts) => path.join(...parts),
    dirname: (target) => path.dirname(target),
    resolve: (target) => path.resolve(target),
    realpath: (target) => target,
    exists: (target) => (opencodeConfigured() && OPENCODE_CONFIG.test(String(target)) ? true : exists(target)),
    stat,
    readText: (target) => (OPENCODE_CONFIG.test(String(target))
      ? (options.readText ? options.readText(target) : '{"mcp":{"servers":{"codetriage":{"type":"local","command":["npx","-y","@funtomd/codetriage","mcp"]}}}}')
      : (options.readText ?? (() => ''))(target)),
    remove: () => {},
    mkdtemp: () => 'TMP',
    cacheDir: () => options.cacheDir ?? 'C:/cache/codetriage',
    homedir: () => options.home ?? 'C:/home',
    writeText: options.writeText ?? (() => {}),
    mkdirp: () => {},
    execFile(file, args = []) {
      calls.push(`${file} ${args.join(' ')}`);
      // A spawn that fails: the caller must survive a throwing command, as it must survive a CLI
      // that exits non-zero.
      if (execThrows(file, args)) throw new Error(`spawn ${file} ENOENT`);
      if (file === 'where' || file === 'which') {
        const wanted = typeof where === 'object' && where !== null ? Boolean(where[args[0]]) : where;
        const output = typeof where === 'string' ? where : `C:/bin/${args[0]}`;
        return { status: wanted ? 0 : 1, stdout: wanted ? output : '', stderr: '' };
      }
      // The three agent CLIs, routed by their own `mcp` subcommands, over the state a test sets.
      // The CLI arrives as a resolved path once integrations.js has located it, so the route is by
      // base name, with any Windows shim extension stripped.
      const cli = path.basename(file).replace(/\.(exe|cmd|bat|ps1)$/i, '');
      if (AGENT_CLIS.has(cli)) {
        const current = agentState[cli] ?? 'absent';
        const ours = cli === 'claude'
          ? 'codetriage:\n  Command: npx\n  Args: -y @funtomd/codetriage mcp\n'
          : 'codetriage\n  command: npx\n  args: -y @funtomd/codetriage mcp\n';
        const theirs = cli === 'claude'
          ? 'codetriage:\n  Command: node\n  Args: /home/me/mine.js\n'
          : 'codetriage\n  command: node\n  args: /home/me/mine.js\n';
        if (args[0] === 'mcp' && args[1] === 'list') {
          // A CLI that fails while still printing: the caller must read that as unknown, not absent.
          const failing = (options.listRuns ?? {})[cli];
          if (failing) return { status: failing.status ?? 1, stdout: failing.stdout ?? '', stderr: failing.stderr ?? '' };
          return { status: 0, stdout: current === 'absent' ? 'No MCP servers configured\n' : '  codetriage  configured\n', stderr: '' };
        }
        if (args[0] === 'mcp' && args[1] === 'get') {
          if (current === 'absent') return { status: 1, stdout: '', stderr: 'No MCP server found with name: codetriage' };
          return { status: 0, stdout: current === 'different' ? theirs : ours, stderr: '' };
        }
        if (args[0] === 'mcp' && args[1] === 'add') {
          if (current !== 'absent') return { status: 1, stdout: '', stderr: 'already exists' };
          agentState[cli] = 'ours';
          return { status: 0, stdout: 'added\n', stderr: '' };
        }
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
        return {
          status: lizardState ? 0 : 1,
          stdout: lizardState ? (options.lizardVersion ?? '1.26.1') : '',
          stderr: lizardState ? '' : 'No module named lizard',
        };
      }
      if (args.includes('lizard') && args.includes('--csv')) {
        // The cognitive probe is one small file; it answers the mode for the whole run, so
        // `cognitive: false` simulates an old lizard for both the probe and the main call.
        const last = args[args.length - 1];
        if (String(last).endsWith('probe.ts')) {
          const row = '1,1,10,1,1,"probe@1-1@probe.ts","probe.ts","probe","probe( x )",1,1,0';
          const old = '1,1,10,1,1,"probe@1-1@probe.ts","probe.ts","probe","probe( x )",1,1';
          return { status: 0, stdout: options.cognitive === false ? old : row, stderr: '' };
        }
        if (typeof options.lizardRun === 'function') {
          const custom = options.lizardRun(args);
          if (custom) return { status: custom.status ?? 0, stdout: custom.stdout ?? '', stderr: custom.stderr ?? '' };
        }
        const run = lizardRuns.all ?? { status: 0, stdout: '', stderr: '' };
        if (options.cognitive === false && run.stdout) {
          // The old lizard also omits the twelfth column from the main report.
          const trimmed = String(run.stdout)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
              const fields = line.split(',');
              return fields.slice(0, 11).join(',');
            })
            .join('\n');
          return { status: run.status ?? 0, stdout: trimmed, stderr: run.stderr ?? '' };
        }
        return { status: run.status ?? 0, stdout: run.stdout ?? '', stderr: run.stderr ?? '' };
      }
      return { status: 0, stdout: '', stderr: '' };
    },
  };
}

// A fake home and a fake cache: every file the install step writes is a row in `files`, keyed by
// POSIX-normalised absolute path, so a second run can be checked byte for byte and nothing here
// touches a real configuration.
export function makeMemoryRuntime({ path = { opencode: true, claude: true, codex: true }, agents = {}, files = new Map(), cacheDir } = {}) {
  const base = makeRuntime({ where: path, cacheDir, agents: { opencode: 'absent', claude: 'absent', codex: 'absent', ...agents } });
  const norm = (target) => String(target).replace(/\\/g, '/');
  const dirs = [];
  let writes = 0;
  return {
    ...base,
    files,
    dirs,
    get writes() { return writes; },
    exists: (target) => files.has(norm(target)) || base.exists(target),
    readText: (target) => (files.has(norm(target)) ? files.get(norm(target)) : base.readText(target)),
    writeText: (target, text) => { writes += 1; files.set(norm(target), text); },
    mkdirp: (target) => { dirs.push(norm(target)); },
  };
}

// The command line is a thin shell: it parses arguments, resolves one subcommand
// through a lazy import, and maps one refusal to one code and one exit status
// (contracts/cli.md). It never touches the filesystem itself — the directory
// check arrives as an injected port, wired by bin/codetriage.js.

import path from 'node:path';

import pkg from '../package.json' with { type: 'json' };
import { CodetriageError, NoInputError, UsageError } from './errors.js';
import { AGENTS } from './integrations.js';

const AGENT_IDS = AGENTS.map((agent) => agent.id);

const USAGE = `codetriage — rank the files of a repository worth fixing first

Usage:
  codetriage slice [path] [--out <dir>] [--config <file>] [--allow-degraded]
  codetriage mcp   [path] [--config <file>]
  codetriage doctor            # which analyzers are present and how to install the rest
  codetriage setup [--agents <id1,id2>] [--adopt-assets]   # register the MCP server in the agents you pick
  codetriage --help
  codetriage --version

path defaults to "." — the current directory. \`slice\` writes its artifacts to ./.codetriage
(created if missing), so they stay out of the repository root, and --out names another
directory. The configuration file defaults to <path>/codetriage.config.json and is
optional. setup asks which detected agents should get the MCP server; --agents skips that
question (valid ids: ${AGENT_IDS.join(', ')}).`;

function takeValue(rest, index, flag) {
  const value = rest[index];
  if (value === undefined || value.startsWith('-')) {
    throw new UsageError(`the ${flag} flag needs a value`);
  }
  return value;
}

// `--agents id1,id2` names the agents to register into, so the id list is a usage error's
// business: an unknown id names the valid ones instead of silently writing nowhere.
function parseAgentIds(value) {
  const ids = value.split(',').map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) throw new UsageError('the --agents flag needs at least one agent id');
  const unknown = ids.filter((id) => !AGENT_IDS.includes(id));
  if (unknown.length > 0) {
    throw new UsageError(`unknown agent id: ${unknown.join(', ')}; the valid ids are ${AGENT_IDS.join(', ')}`);
  }
  return [...new Set(ids)];
}

// Turn argv into a parsed request, or throw a UsageError. Help and version short
// circuit before any command is resolved, so a missing command module cannot break
// either of them.
export function parseArgs(argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true };
  if (argv.includes('--version') || argv.includes('-v')) return { version: true };

  const [command, ...rest] = argv;
  if (command === undefined) {
    throw new UsageError('no subcommand given; expected slice, mcp, doctor or setup');
  }
  if (!['slice', 'mcp', 'doctor', 'setup'].includes(command)) {
    throw new UsageError(`unknown subcommand: ${command}`);
  }
  if (command === 'doctor' || command === 'setup') {
    let agents = null;
    let adoptAssets = false;
    for (let i = 0; i < rest.length; i += 1) {
      if (command === 'setup' && rest[i] === '--agents') {
        agents = parseAgentIds(takeValue(rest, i + 1, '--agents'));
        i += 1;
      } else if (command === 'setup' && rest[i] === '--adopt-assets') {
        adoptAssets = true;
      } else if (!rest[i].startsWith('-')) {
        throw new UsageError(`the ${command} command takes no arguments`);
      } else {
        throw new UsageError(`unknown flag: ${rest[i]}`);
      }
    }
    return { command, path: '.', agents, adoptAssets };
  }

  let target = null;
  let out;
  let config = null;
  let allowDegraded = false;

  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (token === '--out') {
      if (command !== 'slice') throw new UsageError('--out is only valid for slice');
      out = takeValue(rest, i + 1, '--out');
      i += 1;
    } else if (token === '--config') {
      config = takeValue(rest, i + 1, '--config');
      i += 1;
    } else if (token === '--allow-degraded') {
      if (command !== 'slice') throw new UsageError('--allow-degraded is only valid for slice');
      allowDegraded = true;
    } else if (token.startsWith('-')) {
      throw new UsageError(`unknown flag: ${token}`);
    } else if (target === null) {
      target = token;
    } else {
      throw new UsageError(`unexpected argument: ${token}`);
    }
  }

  const targetPath = target ?? '.';
  return {
    command,
    path: targetPath,
    // --out is the slice command's own default when absent: ./.codetriage, not the analysed
    // path, so a bare `codetriage slice` keeps the artifacts out of the repository root.
    out,
    config: config ?? path.join(targetPath, 'codetriage.config.json'),
    allowDegraded,
  };
}

// The default command resolver: a lazy import, so help and version never load a
// command module and a missing one fails only when that command is actually run.
async function defaultLoadCommand(name) {
  return import(`./commands/${name}.js`);
}

function describe(error) {
  if (error instanceof CodetriageError) {
    return { line: `${error.code}: ${error.message}`, exit: error.exit };
  }
  const code = typeof error?.code === 'string' ? error.code : 'E_INTERNAL';
  const message = error instanceof Error ? error.message : String(error);
  return { line: `${code}: ${message}`, exit: 2 };
}

// Run one command line. Returns the process exit code; never throws. Injected
// dependencies (all optional): stdout, stderr, isDirectory(path), loadCommand(name).
export async function run(argv, deps = {}) {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const isDirectory = deps.isDirectory;
  const loadCommand = deps.loadCommand ?? defaultLoadCommand;

  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    const { line, exit } = describe(error);
    stderr.write(`${line}\n`);
    return exit;
  }

  if (parsed.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (parsed.version) {
    stdout.write(`${pkg.version}\n`);
    return 0;
  }

  try {
    if (typeof isDirectory === 'function' && !(await isDirectory(parsed.path))) {
      throw new NoInputError(parsed.path);
    }
    const loaded = await loadCommand(parsed.command);
    const command = loaded?.default ?? loaded?.run ?? loaded;
    if (typeof command !== 'function') {
      throw new UsageError(`the ${parsed.command} command is unavailable`);
    }
    const code = await command({
      path: parsed.path,
      out: parsed.out,
      config: parsed.config,
      allowDegraded: parsed.allowDegraded,
      agents: parsed.agents,
      adoptAssets: parsed.adoptAssets,
      stdout,
      stderr,
    });
    return Number.isInteger(code) ? code : 0;
  } catch (error) {
    const { line, exit } = describe(error);
    stderr.write(`${line}\n`);
    return exit;
  }
}

// The only module that touches the filesystem, a child process or the system
// temporary directory. Every other module receives this access through the ports
// this factory returns, so the rest of the package is testable with a fake
// runtime and no temporary files.

import {
  readFileSync,
  readdirSync,
  statSync,
  realpathSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

// Build a runtime object. Overrides let a test replace any single port.
export function createRuntime(overrides = {}) {
  return {
    // --- filesystem ---
    readText(target) {
      return readFileSync(target, 'utf8');
    },
    readBytes(target) {
      return readFileSync(target);
    },
    exists(target) {
      return existsSync(target);
    },
    stat(target) {
      const info = statSync(target);
      return { isDirectory: info.isDirectory(), isFile: info.isFile(), size: info.size };
    },
    realpath(target) {
      return realpathSync(target);
    },
    readdir(target) {
      return readdirSync(target, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        directory: entry.isDirectory(),
        file: entry.isFile(),
        symlink: entry.isSymbolicLink(),
      }));
    },
    writeText(target, text) {
      writeFileSync(target, text);
    },
    mkdirp(target) {
      mkdirSync(target, { recursive: true });
    },
    remove(target) {
      rmSync(target, { recursive: true, force: true });
    },

    // --- process ---
    // Never throws for a non-zero exit: the caller reads `status`. A spawn fault
    // (binary missing) surfaces as a non-zero status with the message in stderr.
    // On Windows a `.cmd`/`.bat` shim cannot be launched by execFile directly, so
    // those are run through the shell; an .exe (python) is launched normally and
    // keeps its stdin.
    execFile(file, args = [], options = {}) {
      const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(file);
      const common = {
        cwd: options.cwd,
        env: options.env,
        input: options.input,
        timeout: options.timeout,
        maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
        encoding: 'utf8',
        windowsHide: true,
        // execFileSync inherits stderr by default, so a failing child (a `where` miss, a
        // launcher stub) would write its own message into OUR stderr. Pipe it instead:
        // the caller reads `stderr` from the returned status.
        stdio: ['pipe', 'pipe', 'pipe'],
      };
      try {
        let stdout;
        if (useShell) {
          // A cmd shim runs through the shell; build the command string so Node does
          // not warn about unescaped args, quoting any argument that holds a space.
          const quote = (part) => (/\s/.test(part) ? `"${part}"` : part);
          stdout = execFileSync([file, ...args].map(quote).join(' '), { ...common, shell: true });
        } else {
          stdout = execFileSync(file, args, common);
        }
        return { status: 0, stdout: stdout ?? '', stderr: '' };
      } catch (error) {
        return {
          status: typeof error.status === 'number' ? error.status : 1,
          stdout: error.stdout ? String(error.stdout) : '',
          stderr: error.stderr ? String(error.stderr) : String(error.message ?? error),
        };
      }
    },

    // --- temp + path helpers ---
    tmpdir() {
      return tmpdir();
    },
    // A per-user cache directory for state that must survive a run (the remembered
    // answer to the install offer). Never a temp directory: it would be cleaned.
    cacheDir() {
      const base = process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(homedir(), '.cache');
      return path.join(base, 'codetriage');
    },
    // The user's home directory, for the agent config paths of integrations.js.
    homedir() {
      return homedir();
    },
    mkdtemp(prefix) {
      return mkdtempSync(path.join(tmpdir(), prefix));
    },
    join: path.join,
    resolve: path.resolve,
    relative: path.relative,
    dirname: path.dirname,
    basename: path.basename,
    sep: path.sep,
    // The platform is a fact, not an assumption: a POSIX absolute path is compared
    // case-sensitively on Linux and case-insensitively on macOS, and a test can model either.
    platform: process.platform,

    ...overrides,
  };
}

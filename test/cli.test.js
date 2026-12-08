// Requirement 1.4 (a path that is not a directory is E_NO_INPUT, exit 2) and the
// CLI surface of contracts/cli.md: help, version, an unknown subcommand, a bare
// command that falls back to the working directory, and one refusal mapped to one
// code and one exit status.

import test from 'node:test';
import assert from 'node:assert/strict';

import pkg from '../package.json' with { type: 'json' };
import { parseArgs, run } from '../src/cli.js';

function sink() {
  const parts = [];
  return {
    write(chunk) {
      parts.push(String(chunk));
      return true;
    },
    get text() {
      return parts.join('');
    },
  };
}

test('--help prints usage and exits 0 without loading a command module', async () => {
  const stdout = sink();
  const stderr = sink();
  let loaded = false;
  const code = await run(['--help'], {
    stdout,
    stderr,
    loadCommand: async () => {
      loaded = true;
      return { default: async () => 0 };
    },
  });
  assert.equal(code, 0);
  assert.match(stdout.text, /slice/);
  assert.match(stdout.text, /mcp/);
  assert.equal(loaded, false, 'help never resolves a command');
  assert.equal(stderr.text, '');
});

test('--version prints the package version and exits 0', async () => {
  const stdout = sink();
  const stderr = sink();
  const code = await run(['--version'], { stdout, stderr });
  assert.equal(code, 0);
  assert.ok(stdout.text.includes(pkg.version), `stdout carries ${pkg.version}`);
});

test('an unknown subcommand is E_USAGE exit 2', async () => {
  const stdout = sink();
  const stderr = sink();
  const code = await run(['frobnicate'], { stdout, stderr });
  assert.equal(code, 2);
  assert.match(stderr.text, /E_USAGE/);
  assert.equal(stdout.text, '');
});

test('an unknown flag is E_USAGE exit 2', async () => {
  const stdout = sink();
  const stderr = sink();
  const code = await run(['slice', '--bogus'], { stdout, stderr, isDirectory: async () => true });
  assert.equal(code, 2);
  assert.match(stderr.text, /E_USAGE/);
});

test('a bare slice falls back to the working directory', async () => {
  const stdout = sink();
  const stderr = sink();
  let received = null;
  const code = await run(['slice'], {
    stdout,
    stderr,
    isDirectory: async () => true,
    loadCommand: async (name) => {
      assert.equal(name, 'slice');
      return {
        default: async (context) => {
          received = context;
          return 0;
        },
      };
    },
  });
  assert.equal(code, 0);
  assert.equal(received.path, '.');
  assert.equal(received.out, '.');
});

test('a path that is not a directory is E_NO_INPUT exit 2 and writes nothing', async () => {
  const stdout = sink();
  const stderr = sink();
  const code = await run(['slice', 'not-a-dir.txt'], {
    stdout,
    stderr,
    isDirectory: async () => false,
  });
  assert.equal(code, 2);
  assert.match(stderr.text, /E_NO_INPUT/);
  assert.match(stderr.text, /not-a-dir\.txt/);
  assert.equal(stdout.text, '');
});

test('parseArgs defaults path to ".", out to path and config to <path>/codetriage.config.json', () => {
  const parsed = parseArgs(['slice', 'src', '--out', 'dist']);
  assert.equal(parsed.path, 'src');
  assert.equal(parsed.out, 'dist');
  assert.ok(parsed.config.endsWith('codetriage.config.json'));

  const bare = parseArgs(['mcp']);
  assert.equal(bare.path, '.');
  assert.equal(bare.out, '.');
});

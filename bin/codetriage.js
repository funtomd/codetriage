#!/usr/bin/env node
// The entry point: resolve src/cli.js, hand it the one filesystem port it needs,
// and exit with its code. Nothing else lives here.

import { statSync } from 'node:fs';

import { run } from '../src/cli.js';

const isDirectory = (target) => {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
};

process.exitCode = await run(process.argv.slice(2), { isDirectory });

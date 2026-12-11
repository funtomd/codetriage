// Requirement 3.1: the same repository state produces byte-identical artifacts. The
// fixture is sliced twice in two different temporary directories (and ranked, and
// rendered) and the results are compared to each other, never to a stored snapshot.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { slice } from '../src/index.js';
import lines from '../src/adapters/lines/index.js';
import cycles from '../src/adapters/cycles/index.js';
import { toNdjson } from '../src/core/serialise.js';
import { render } from '../src/consumers/html.js';
import { render as renderGraph } from '../src/consumers/graph-html.js';

const CONTENT = {
  'a.ts': 'export const a = 1;\nexport const a2 = 2;\n',
  'b.ts': "import { a } from './a';\nexport const b = a + 1;\nexport default b;\n",
  'c.ts': 'export const c = 3;\n',
};

const injectedEdges = {
  id: 'test/injected-edges',
  provides: [],
  supports: () => true,
  async run() {
    return { status: 'ok', reason: null, edges: [['a.ts', 'b.ts'], ['b.ts', 'a.ts']] };
  },
};

function makeTree() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ct-det-'));
  for (const [name, content] of Object.entries(CONTENT)) writeFileSync(path.join(dir, name), content);
  return dir;
}

test('two runs in two different directories are byte-identical', async () => {
  const dirA = makeTree();
  const dirB = makeTree();
  try {
    const analyzers = [lines, injectedEdges, cycles];
    const a = await slice(dirA, { analyzers });
    const b = await slice(dirB, { analyzers });

    assert.equal(toNdjson(a), toNdjson(b), 'metrics.ndjson is identical');
    assert.equal(render(a), render(b), 'triage.html is identical');
    assert.equal(renderGraph(a), renderGraph(b), 'graph.html is identical');
  } finally {
    rmSync(dirA, { recursive: true, force: true });
    rmSync(dirB, { recursive: true, force: true });
  }
});

test('the same directory sliced twice is byte-identical', async () => {
  const dir = makeTree();
  try {
    const analyzers = [lines, injectedEdges, cycles];
    const first = await slice(dir, { analyzers });
    const second = await slice(dir, { analyzers });
    assert.equal(toNdjson(first), toNdjson(second));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

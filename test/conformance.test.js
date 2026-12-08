// Requirement 5.5 and the conformance layer: the core plus two adapters with no
// external analyzer at all. A small TypeScript fixture is sliced with only the line
// counter and the cycle detector, fed an injected edge set; the documented fields
// are asserted one by one, and the core sources are read to prove no analyzer id
// appears outside the adapter directory.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { slice } from '../src/index.js';
import lines from '../src/adapters/lines/index.js';
import cycles from '../src/adapters/cycles/index.js';

const fixture = fileURLToPath(new URL('./fixtures/conformance', import.meta.url));

// The injected edge set: a two-file cycle between a.ts and b.ts, c.ts isolated.
const injectedEdges = {
  id: 'test/injected-edges',
  provides: [],
  supports: () => true,
  async run() {
    return { status: 'ok', reason: null, edges: [['a.ts', 'b.ts'], ['b.ts', 'a.ts']] };
  },
};

test('the core plus lines and cycles produces the documented fields', async () => {
  const result = await slice(fixture, { analyzers: [lines, injectedEdges, cycles] });
  assert.equal(result.schema, 'metrics/v1');
  assert.equal(result.files.length, 3);

  const a = result.files.find((file) => file.path === 'a.ts');
  assert.equal(a.path, 'a.ts');
  assert.equal(a.language, 'typescript');
  assert.equal(a.loc, 2);
  assert.equal(a.rloc, 2);
  assert.equal(a.in_cycle, true);
  assert.equal(a.dup_lines, null);
  assert.equal(a.complexity, null);
  assert.equal(a.logic_complexity, null);
  assert.equal(a.max_cx_per_fn, null);
  assert.equal(a.long_method, null);

  const c = result.files.find((file) => file.path === 'c.ts');
  assert.equal(c.in_cycle, false, 'an isolated file is known not cyclic');

  const cycle = result.cycles.find((group) => group.members.includes('a.ts') && group.members.includes('b.ts'));
  assert.ok(cycle, 'the two-file cycle is reported');
});

test('no analyzer id appears in the core sources', () => {
  const coreDir = fileURLToPath(new URL('../src/core', import.meta.url));
  const ids = ['own/lines', 'own/cycles', 'own/python-imports', 'dependency-cruiser', 'jscpd'];
  for (const name of readdirSync(coreDir)) {
    if (!name.endsWith('.js')) continue;
    const text = readFileSync(path.join(coreDir, name), 'utf8');
    for (const id of ids) {
      assert.ok(!text.includes(id), `${name} must not name the analyzer ${id}`);
    }
  }
});

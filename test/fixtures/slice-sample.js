// A handful of files in memory, shared by the ranker, serializer, page and server
// tests. The files are deliberately out of path order so a test can prove the
// writer sorts them. The cycle is built by the same helper the slice uses, so its id,
// edges and cuts are the ones a real slice carries.

import { enrichCycleGroup } from '../../src/core/graph.js';

const edges = [
  ['src/a.ts', 'src/b.ts'],
  ['src/b.ts', 'src/a.ts'],
];

export const sampleSlice = {
  schema: 'metrics/v1',
  files: [
    {
      path: 'src/b.ts',
      language: 'typescript',
      loc: 300,
      rloc: 280,
      complexity: null,
      logic_complexity: null,
      max_cx_per_fn: null,
      long_method: null,
      in_cycle: false,
      dup_lines: 0,
    },
    {
      path: 'src/a.ts',
      language: 'typescript',
      loc: 100,
      rloc: 90,
      complexity: null,
      logic_complexity: null,
      max_cx_per_fn: null,
      long_method: null,
      in_cycle: true,
      dup_lines: 10,
    },
    {
      path: 'src/c.py',
      language: 'python',
      loc: 50,
      rloc: 40,
      complexity: null,
      logic_complexity: null,
      max_cx_per_fn: null,
      long_method: null,
      in_cycle: null,
      dup_lines: null,
    },
  ],
  cycles: [enrichCycleGroup('module', ['src/a.ts', 'src/b.ts'], edges)],
  edges,
  clones: [{ a: { path: 'src/a.ts', start: 1, end: 10 }, b: { path: 'src/b.ts', start: 5, end: 14 }, lines: 10, tokens: 80 }],
  meta: {
    analyzers: [
      { id: 'own/lines', status: 'ok', reason: null },
      { id: 'own/cycles', status: 'ok', reason: null },
    ],
    warnings: [],
    ranking: { metric: 'composite', weights: { rloc: 35, dup_lines: 25, in_cycle: 25, max_cx_per_fn: 8, logic_complexity: 5, long_method: 2 }, unavailable: [] },
    counts: { files: 3, cycles: 1, clones: 1 },
  },
};

export default sampleSlice;

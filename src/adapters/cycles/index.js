// own/cycles: the graph consumer. It turns the edges another analyzer produced
// into cycle membership and cycle groups through the one detection in
// core/graph.js. Member of a strongly connected component of two or more files,
// or a self-import, is one group with its members sorted, and every member carries
// a true membership. A language whose graph provider did not run leaves the
// membership null, never false.

import { detectCycleGroups } from '../../core/graph.js';

export const id = 'own/cycles';
export const provides = ['in_cycle'];
export const requires = ['graph'];

export function supports(language) {
  return language === 'typescript' || language === 'javascript' || language === 'vue' || language === 'python';
}

export async function run(context) {
  const graph = context.inputs?.graph;

  // No graph provider ran for any language: membership stays null, never false.
  if (!graph) {
    const values = {};
    for (const file of context.files) values[file] = { in_cycle: null };
    return { status: 'ok', reason: null, values, cycles: [], warnings: [] };
  }

  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const covered = Array.isArray(graph.files) ? new Set(graph.files) : null;

  const { groups, cyclic } = detectCycleGroups(edges);

  const values = {};
  for (const file of context.files) {
    if (covered && !covered.has(file)) continue; // graph unknown for this file: stays null
    values[file] = { in_cycle: cyclic.has(file) };
  }

  return { status: 'ok', reason: null, values, cycles: groups, warnings: [] };
}

const analyzer = { id, provides, requires, supports, run };

export default analyzer;

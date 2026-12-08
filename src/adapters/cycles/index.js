// own/cycles: the graph consumer. It turns the edges another analyzer produced
// into cycle membership and cycle groups. Member of a strongly connected
// component of two or more files, or a self-import, is one group with its members
// sorted, and every member carries a true membership. A language whose graph
// provider did not run leaves the membership null, never false.

export const id = 'own/cycles';
export const provides = ['in_cycle'];
export const requires = ['graph'];

export function supports(language) {
  return language === 'typescript' || language === 'javascript' || language === 'vue' || language === 'python';
}

// Tarjan's strongly connected components over the adjacency map.
function stronglyConnected(nodes, adjacency) {
  let nextIndex = 0;
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const components = [];

  function connect(node) {
    index.set(node, nextIndex);
    low.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const neighbour of adjacency.get(node) ?? []) {
      if (!index.has(neighbour)) {
        connect(neighbour);
        low.set(node, Math.min(low.get(node), low.get(neighbour)));
      } else if (onStack.has(neighbour)) {
        low.set(node, Math.min(low.get(node), index.get(neighbour)));
      }
    }

    if (low.get(node) === index.get(node)) {
      const component = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      components.push(component);
    }
  }

  for (const node of nodes) {
    if (!index.has(node)) connect(node);
  }
  return components;
}

function comparePaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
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

  const adjacency = new Map();
  const nodes = new Set();
  const selfLoops = new Set();
  for (const edge of edges) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const [from, to] = edge;
    if (typeof from !== 'string' || typeof to !== 'string') continue;
    nodes.add(from);
    nodes.add(to);
    if (from === to) {
      selfLoops.add(from);
      continue;
    }
    if (!adjacency.has(from)) adjacency.set(from, []);
    adjacency.get(from).push(to);
  }

  const cyclicFiles = new Set(selfLoops);
  const groups = [];
  for (const component of stronglyConnected([...nodes], adjacency)) {
    if (component.length >= 2) {
      for (const file of component) cyclicFiles.add(file);
      groups.push({ kind: 'module', members: [...component].sort(comparePaths) });
    }
  }
  for (const file of selfLoops) {
    groups.push({ kind: 'module', members: [file] });
  }

  groups.sort((a, b) => a.members.length - b.members.length || comparePaths(a.members[0], b.members[0]));

  const values = {};
  for (const file of context.files) {
    if (covered && !covered.has(file)) continue; // graph unknown for this file: stays null
    values[file] = { in_cycle: cyclicFiles.has(file) };
  }

  return { status: 'ok', reason: null, values, cycles: groups, warnings: [] };
}

const analyzer = { id, provides, requires, supports, run };

export default analyzer;

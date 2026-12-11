// The import graph as data, not as a count: the one definition of a cycle group, of
// the stable id that names it, and of the cuts that break it. The cycle adapter, the
// slice join and every MCP report read this module, so membership, edges, ids and cuts
// cannot disagree between surfaces.

import { createHash } from 'node:crypto';

// A group larger than this answers cuts: null instead of spending time: the candidate
// count is the square of the member count, and an agent can cut a 30-member tangle by
// reading its edges.
export const CUTS_MEMBER_CAP = 30;

export function comparePaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Repository-relative [from, to] pairs, deduplicated and sorted by from, then to.
// Every surface receives edges through this function, so the order is the same on
// every platform and in every report.
export function normaliseEdges(edges) {
  const seen = new Set();
  const out = [];
  for (const edge of Array.isArray(edges) ? edges : []) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const [from, to] = edge;
    if (typeof from !== 'string' || typeof to !== 'string') continue;
    const key = `${from}\u0000${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([from, to]);
  }
  out.sort((a, b) => comparePaths(a[0], b[0]) || comparePaths(a[1], b[1]));
  return out;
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

function adjacencyOf(edges) {
  const adjacency = new Map();
  const nodes = new Set();
  const selfLoops = new Set();
  for (const [from, to] of edges) {
    nodes.add(from);
    nodes.add(to);
    if (from === to) {
      selfLoops.add(from);
      continue;
    }
    if (!adjacency.has(from)) adjacency.set(from, []);
    adjacency.get(from).push(to);
  }
  return { adjacency, nodes, selfLoops };
}

// The cycle detection itself: components of two or more files, plus a self-import,
// are groups with sorted members. `cyclic` is the set whose in_cycle is true.
export function detectCycleGroups(edges) {
  const normalised = normaliseEdges(edges);
  const { adjacency, nodes, selfLoops } = adjacencyOf(normalised);
  const cyclic = new Set(selfLoops);
  const groups = [];
  for (const component of stronglyConnected([...nodes].sort(comparePaths), adjacency)) {
    if (component.length < 2) continue;
    for (const file of component) cyclic.add(file);
    groups.push({ kind: 'module', members: [...component].sort(comparePaths) });
  }
  for (const file of [...selfLoops].sort(comparePaths)) groups.push({ kind: 'module', members: [file] });
  groups.sort((a, b) => a.members.length - b.members.length || comparePaths(a.members[0], b.members[0]));
  return { groups, cyclic };
}

// A stable id: derived from the kind and the sorted members, so the same cycle keeps
// the same id across runs, reorderings and platforms, and two groups cannot collide.
export function cycleId(kind, members) {
  const digest = createHash('sha1').update(`${kind}\u0000${members.join('\u0000')}`, 'utf8').digest('hex');
  return `cycle-${digest.slice(0, 12)}`;
}

function componentSizes(nodes, edges) {
  const { adjacency } = adjacencyOf(edges);
  return stronglyConnected(nodes, adjacency).map((component) => component.length);
}

// How many files outside the group import each member: a barrel pulled by forty
// modules is not the same node as a private helper. The MCP report and the graph
// page both count the pull through this function, so they cannot disagree.
export function externalImporterCounts(members, edges) {
  const memberSet = new Set(members);
  const counts = {};
  for (const member of members) counts[member] = 0;
  for (const edge of Array.isArray(edges) ? edges : []) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const [from, to] = edge;
    if (memberSet.has(from) || !memberSet.has(to)) continue;
    counts[to] += 1;
  }
  return counts;
}

// A cut is an edge whose removal stops the group being one cycle group. Candidates are
// the group's own edges, one at a time; a removal survives as a cut when the residual
// subgraph is no longer one group covering every member. Each surviving candidate
// reports the resulting number of strongly connected components and the largest one,
// sorted by effect: fewest components first, then the smallest largest component.
export function groupCuts(members, edges) {
  const cuts = [];
  for (let removed = 0; removed < edges.length; removed += 1) {
    const rest = edges.filter((_, at) => at !== removed);
    const residual = detectCycleGroups(rest);
    const stillOne = residual.groups.length === 1 && residual.groups[0].members.length === members.length;
    if (stillOne) continue;
    const sizes = componentSizes(members, rest);
    cuts.push({ edge: [...edges[removed]], components: sizes.length, largest: Math.max(0, ...sizes) });
  }
  cuts.sort(
    (a, b) => a.components - b.components || a.largest - b.largest || comparePaths(a.edge[0], b.edge[0]) || comparePaths(a.edge[1], b.edge[1]),
  );
  return cuts;
}

// One group as the slice holds it: the stable id, the members, the edges inside the
// group and, unless the group is over the cap, its cuts. `note` says why cuts are null.
export function enrichCycleGroup(kind, members, edges) {
  const memberSet = new Set(members);
  const internal = edges.filter(([from, to]) => memberSet.has(from) && memberSet.has(to));
  const group = { id: cycleId(kind, members), kind, members, edges: internal, cuts: null, note: null };
  if (members.length > CUTS_MEMBER_CAP) {
    group.note = `cuts not computed: ${members.length} members exceeds the ${CUTS_MEMBER_CAP}-member cap`;
    return group;
  }
  group.cuts = groupCuts(members, internal);
  return group;
}

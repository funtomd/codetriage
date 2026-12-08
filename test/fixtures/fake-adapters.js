// Three interchangeable fake analyzers for the registry and guard tests. They
// carry the Analyzer shape and touch no filesystem.

export const lines = {
  id: 'fake/lines',
  provides: ['loc', 'rloc'],
  supports: (language) => language === 'typescript' || language === 'javascript',
  async run(context) {
    const values = {};
    for (const file of context.files) values[file] = { loc: 1, rloc: 1 };
    return { status: 'ok', reason: null, values };
  },
};

export const dup = {
  id: 'fake/dup',
  provides: ['dup_lines'],
  supports: (language) => language === 'typescript' || language === 'javascript',
  async run() {
    return { status: 'ok', reason: null, values: {} };
  },
};

export const cycles = {
  id: 'fake/cycles',
  provides: ['in_cycle'],
  requires: ['graph'],
  supports: (language) => language === 'typescript' || language === 'javascript',
  async run(context) {
    const edges = context.inputs?.graph?.edges ?? [];
    return {
      status: 'ok',
      reason: null,
      values: {},
      cycles: edges.length ? [{ kind: 'module', members: ['a.ts', 'b.ts'] }] : [],
    };
  },
};

export const fakes = [lines, dup, cycles];

// The MCP server (contracts/mcp.md): a consumer that holds one slice in memory and
// answers JSON-RPC 2.0 frames over stdio. It never calls an analyzer per request.
// Nothing but a frame reaches the output; a bad frame is answered and the next one
// is still served.

import pkg from '../../package.json' with { type: 'json' };
import { rank } from '../core/rank.js';

const PROTOCOL_VERSIONS = ['2025-06-18', '2026-07-28'];
const DEFAULT_PROTOCOL = '2025-06-18';

const WORST_FILES_METRICS = [
  'score',
  'loc',
  'rloc',
  'dup_lines',
  'complexity',
  'logic_complexity',
  'max_cx_per_fn',
  'long_method',
  'in_cycle',
];

const TOOLS = [
  {
    name: 'worst_files',
    description: 'Rank repository files worst-first by the composite score or a single metric.',
    inputSchema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: WORST_FILES_METRICS },
        n: { type: 'integer', minimum: 1, maximum: 1000 },
        path: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'cycles',
    description: 'List the import-cycle groups of the repository.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'duplicates',
    description: 'List clone pairs, optionally limited to a path prefix.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false },
  },
];

function invalidParams(message) {
  return Object.assign(new Error(message), { rpcCode: -32602 });
}

function errorFrame(id, code, message) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function resultFrame(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function pathMatches(filePath, prefix) {
  if (!prefix) return true;
  return filePath === prefix || filePath.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`) || filePath.startsWith(prefix);
}

function worstFiles(slice, params) {
  const metric = params.metric ?? 'score';
  if (!WORST_FILES_METRICS.includes(metric)) throw invalidParams(`unknown metric: ${metric}`);
  const n = params.n ?? 20;
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw invalidParams(`n must be an integer in 1..1000, got ${n}`);
  if (params.path !== undefined && typeof params.path !== 'string') throw invalidParams('path must be a string');

  const files = (slice.files ?? []).filter((file) => pathMatches(file.path, params.path));
  const working = { schema: slice.schema, files };
  const ranked = metric === 'score' ? rank(working, { limit: n }) : rank(working, { metric, limit: n });

  return {
    metric,
    n,
    weights: ranked.weights,
    total: files.length,
    excluded: ranked.excluded,
    files: ranked.files.map((file) => ({ ...file, score: metric === 'score' ? file.score : file[metric] })),
  };
}

function cyclesPayload(slice) {
  const groups = (slice.cycles ?? []).map((cycle) => ({ kind: cycle.kind, members: [...cycle.members] }));
  return { total: groups.length, groups };
}

function duplicatesPayload(slice, params) {
  if (params.path !== undefined && typeof params.path !== 'string') throw invalidParams('path must be a string');
  const pairs = (slice.clones ?? [])
    .filter((clone) => !params.path || pathMatches(clone.a.path, params.path) || pathMatches(clone.b.path, params.path))
    .map((clone) => ({
      a: { path: clone.a.path, start: clone.a.start, end: clone.a.end },
      b: { path: clone.b.path, start: clone.b.start, end: clone.b.end },
      lines: clone.lines,
      tokens: clone.tokens,
    }));
  return { total: pairs.length, pairs };
}

function toolCall(slice, id, params) {
  if (params === null || typeof params !== 'object') throw invalidParams('params must be an object');
  const name = params.name;
  if (typeof name !== 'string') throw invalidParams('a tool call needs a tool name');
  const args = params.arguments ?? {};
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw invalidParams('arguments must be an object');

  let payload;
  if (name === 'worst_files') payload = worstFiles(slice, args);
  else if (name === 'cycles') payload = cyclesPayload(slice, args);
  else if (name === 'duplicates') payload = duplicatesPayload(slice, args);
  else throw Object.assign(new Error(`unknown tool: ${name}`), { rpcCode: -32601 });

  return resultFrame(id, { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: false });
}

// Answer one line. Returns a response object, or null when the line needs no answer
// (a notification, or a request without an id).
export function handleLine(slice, line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return errorFrame(null, -32700, 'parse error');
  }
  if (message === null || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') {
    return errorFrame(message?.id ?? null, -32600, 'invalid request');
  }
  const method = message.method;
  if (typeof method !== 'string') return errorFrame(message.id ?? null, -32600, 'invalid request: no method');
  if (method === 'notifications/initialized') return null;
  if (!('id' in message)) return null; // a notification we do not answer

  const id = message.id;
  try {
    if (method === 'initialize') {
      const requested = message.params?.protocolVersion;
      const version = PROTOCOL_VERSIONS.includes(requested) ? requested : DEFAULT_PROTOCOL;
      return resultFrame(id, { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'codetriage', version: pkg.version } });
    }
    if (method === 'ping') return resultFrame(id, {});
    if (method === 'tools/list') return resultFrame(id, { tools: TOOLS });
    if (method === 'tools/call') return toolCall(slice, id, message.params);
    return errorFrame(id, -32601, `unknown method: ${method}`);
  } catch (error) {
    if (error && error.rpcCode) return errorFrame(id, error.rpcCode, error.message);
    return errorFrame(id, -32603, 'internal error');
  }
}

// Wire a slice to a pair of line streams. Resolves when input ends.
export function serve(slice, { input, output }) {
  let buffer = '';
  return new Promise((resolve) => {
    const emit = (line) => {
      const response = handleLine(slice, line);
      if (response !== null) output.write(`${JSON.stringify(response)}\n`);
    };
    input.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, '');
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') emit(line);
      }
    });
    const finish = () => {
      if (buffer.trim() !== '') emit(buffer);
      buffer = '';
      resolve();
    };
    input.on('end', finish);
    input.on('error', finish);
  });
}

export default { handleLine, serve, TOOLS };

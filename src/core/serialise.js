// The canonical NDJSON writer (contracts/metrics-v1.md): one JSON object per line,
// the eleven keys in alphabetical order, rows sorted by path in byte order, UTF-8
// with no byte-order mark and a trailing newline on every line, no float.

export const SCHEMA = 'metrics/v1';

// Exactly the eleven keys of a FileRecord, in alphabetical order.
export const KEY_ORDER = Object.freeze([
  'complexity',
  'dup_lines',
  'in_cycle',
  'language',
  'loc',
  'logic_complexity',
  'long_method',
  'max_cx_per_fn',
  'path',
  'rloc',
  'v',
]);

function compareBytes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function cell(field, value) {
  if (field === 'v') return 1;
  if (field === 'language' || field === 'path') {
    if (typeof value !== 'string') throw new TypeError(`metrics/v1 needs a string ${field}, got ${value}`);
    return value;
  }
  if (field === 'in_cycle') {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'boolean') throw new TypeError(`metrics/v1 needs a boolean in_cycle, got ${value}`);
    return value;
  }
  if (value === null || value === undefined) return null;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TypeError(`metrics/v1 forbids a non-integer ${field}: ${value}`);
  }
  return value;
}

// One canonical record object from a slice file, keys already in order.
export function recordOf(file) {
  return {
    complexity: cell('complexity', file.complexity),
    dup_lines: cell('dup_lines', file.dup_lines),
    in_cycle: cell('in_cycle', file.in_cycle),
    language: cell('language', file.language),
    loc: cell('loc', file.loc),
    logic_complexity: cell('logic_complexity', file.logic_complexity),
    long_method: cell('long_method', file.long_method),
    max_cx_per_fn: cell('max_cx_per_fn', file.max_cx_per_fn),
    path: cell('path', file.path),
    rloc: cell('rloc', file.rloc),
    v: 1,
  };
}

// The whole file as a string: rows sorted by path, one trailing newline per line.
// An empty slice is the empty string.
export function toNdjson(slice) {
  if (!slice || slice.schema !== SCHEMA) {
    throw new TypeError(`the slice schema must be ${SCHEMA}`);
  }
  const files = [...slice.files].sort((a, b) => compareBytes(a.path, b.path));
  if (files.length === 0) return '';
  return `${files.map((file) => JSON.stringify(recordOf(file))).join('\n')}\n`;
}

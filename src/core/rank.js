// The ranker: a pure function of a slice and a weight table (architecture.md
// § Ranking). The composite score divides by the sum of the weights, so a user's
// own weights need not sum to anything, and the score is computed here and never
// stored in a record.

export const METRIC_FIELDS = Object.freeze([
  'complexity',
  'dup_lines',
  'in_cycle',
  'loc',
  'logic_complexity',
  'long_method',
  'max_cx_per_fn',
  'rloc',
]);

export const DEFAULT_WEIGHTS = Object.freeze({
  rloc: 35,
  dup_lines: 25,
  in_cycle: 25,
  max_cx_per_fn: 8,
  logic_complexity: 5,
  long_method: 2,
});

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function compareBytes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

const TERMS = {
  rloc: (file) => Math.min(1, num(file.rloc) / 400),
  dup_lines: (file) => (num(file.rloc) > 0 ? Math.min(1, num(file.dup_lines) / num(file.rloc)) : 0),
  in_cycle: (file) => (file.in_cycle === true ? 1 : 0),
  // Divisors chosen so p95 of a real repository lands near 1.0; measured p95 across
  // language-service, kanji-flow and codetriage: 11-28 CCN for max_cx_per_fn and 32-65
  // for the cognitive sum (specs/codetriage-mvp/measurements/gate-spec-lizard-amendment.md).
  max_cx_per_fn: (file) => Math.min(1, num(file.max_cx_per_fn) / 15),
  logic_complexity: (file) => Math.min(1, num(file.logic_complexity) / 50),
  long_method: (file) => Math.min(1, num(file.long_method) / 5),
};

const round = (value) => Math.round(value * 1e6) / 1e6;

// The composite score of one file for one weight table. A field without a term
// (complexity) and a non-numeric weight are ignored; a null field contributes 0.
export function score(file, weights = DEFAULT_WEIGHTS) {
  let weighted = 0;
  let total = 0;
  for (const [field, weight] of Object.entries(weights)) {
    const term = TERMS[field];
    if (!term || typeof weight !== 'number') continue;
    total += weight;
    weighted += weight * term(file);
  }
  return total > 0 ? weighted / total : 0;
}

// The total order for equal primary keys: in_cycle true first, then rloc
// descending, then path ascending.
function tieBreak(a, b) {
  const ca = a.in_cycle === true ? 1 : 0;
  const cb = b.in_cycle === true ? 1 : 0;
  if (cb !== ca) return cb - ca;
  const ra = num(a.rloc);
  const rb = num(b.rloc);
  if (rb !== ra) return rb - ra;
  return compareBytes(a.path, b.path);
}

function compareField(field) {
  return (a, b) => {
    if (field === 'in_cycle') {
      const na = a.in_cycle === true ? 1 : 0;
      const nb = b.in_cycle === true ? 1 : 0;
      if (nb !== na) return nb - na;
    } else {
      const na = num(a[field]);
      const nb = num(b[field]);
      if (nb !== na) return nb - na;
    }
    return tieBreak(a, b);
  };
}

// Rank a slice. options.metric is "composite" (default) or a metric field;
// options.weights overrides the defaults; options.limit takes the worst n.
export function rank(slice, options = {}) {
  const metric = options.metric ?? 'composite';
  const files = Array.isArray(slice?.files) ? slice.files : [];
  const unavailable = METRIC_FIELDS.filter((field) => files.every((file) => file[field] === null || file[field] === undefined));

  if (metric === 'composite') {
    const weights = options.weights ?? DEFAULT_WEIGHTS;
    const ranked = files
      .map((file) => ({ ...file, score: round(score(file, weights)) }))
      .sort((a, b) => (b.score - a.score) || tieBreak(a, b));
    return {
      metric,
      weights,
      unavailable,
      excluded: 0,
      files: options.limit ? ranked.slice(0, options.limit) : ranked,
    };
  }

  const present = files.filter((file) => file[metric] !== null && file[metric] !== undefined);
  const excluded = files.length - present.length;
  const ranked = [...present].sort(compareField(metric));
  return {
    metric,
    weights: null,
    unavailable,
    excluded,
    files: options.limit ? ranked.slice(0, options.limit) : ranked,
  };
}

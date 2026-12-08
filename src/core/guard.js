// The only caller an adapter may assume: one call per run, one timeout, one
// try/catch. A throw, a non-zero exit, a malformed result or a timeout becomes a
// typed AnalyzerResult that names its reason (contracts/analyzer.md § Errors).
// The guard never rethrows and never fails the command.

const REASONS = new Set([
  'binary-missing',
  'interpreter-missing',
  'no-modules',
  'exit-nonzero',
  'bad-output',
  'timeout',
  'threw',
]);

const VALID_STATUSES = new Set(['ok', 'degraded', 'unavailable', 'failed']);

const DEFAULT_TIMEOUT_MS = 30000;

function withTimeout(promise, ms, id) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return Promise.resolve(promise);
  }
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${id} timed out after ${ms} ms`);
      error.name = 'TimeoutError';
      error.reason = 'timeout';
      reject(error);
    }, ms);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

function failure(reason, warning) {
  return { status: 'failed', reason, values: {}, warnings: warning ? [warning] : [] };
}

function fromError(error, id) {
  if (error && error.name === 'TimeoutError') {
    return failure('timeout', `${id}: abandoned after its timeout`);
  }
  if (error && REASONS.has(error.reason)) {
    return failure(error.reason, `${id}: ${error.message ?? error.reason}`);
  }
  const message = error instanceof Error ? error.message : String(error);
  return failure('threw', `${id}: ${message}`);
}

function normaliseResult(result, id) {
  if (result === null || typeof result !== 'object' || !VALID_STATUSES.has(result.status)) {
    return failure('bad-output', `${id}: returned a malformed result`);
  }
  return result;
}

// Run one analyzer under a timeout. Options: { timeoutMs }, falling back to the
// context's own options.timeoutMs and then to the default.
export async function guard(analyzer, context, options = {}) {
  const timeoutMs = options.timeoutMs ?? context?.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let result;
  try {
    result = await withTimeout(analyzer.run(context), timeoutMs, analyzer.id);
  } catch (error) {
    return fromError(error, analyzer.id);
  }
  return normaliseResult(result, analyzer.id);
}

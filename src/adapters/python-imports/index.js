// own/python-imports: the Python graph producer. It probes python3, python and the
// Windows py -3 launcher in order, then runs the stdlib-only scan.py with -B -E -s
// so nothing is written into the target. The candidate list travels on stdin as a
// JSON array; the resolved edges come back as one JSON array per line.

import { fileURLToPath } from 'node:url';

export const id = 'own/python-imports';
export const provides = [];
export const requires = [];

export function supports(language) {
  return language === 'python';
}

const SCAN = fileURLToPath(new URL('./scan.py', import.meta.url));

const INTERPRETERS = [
  { file: 'python3', prefix: [] },
  { file: 'python', prefix: [] },
  { file: 'py', prefix: ['-3'] },
];

function findInterpreter(runtime, root) {
  for (const interpreter of INTERPRETERS) {
    const probe = runtime.execFile(interpreter.file, [...interpreter.prefix, '--version'], { cwd: root });
    if (probe.status === 0) return interpreter;
  }
  return null;
}

export async function run(context) {
  const { runtime, root } = context;
  const pythonFiles = context.files.filter((file) => file.endsWith('.py'));
  const wanted = new Set(pythonFiles);

  const interpreter = findInterpreter(runtime, root);
  if (!interpreter) {
    return {
      status: 'unavailable',
      reason: 'interpreter-missing',
      edges: [],
      warnings: [`${id}: no Python interpreter found (python3, python, py -3)`],
    };
  }

  const result = runtime.execFile(
    interpreter.file,
    [...interpreter.prefix, '-B', '-E', '-s', SCAN, '--root', root],
    { cwd: root, input: JSON.stringify(pythonFiles) },
  );

  if (result.status !== 0) {
    return { status: 'failed', reason: 'exit-nonzero', edges: [], warnings: [`${id}: the scan exited with status ${result.status}`] };
  }

  const seen = new Set();
  const edges = [];
  for (const line of (result.stdout ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    let pair;
    try {
      pair = JSON.parse(trimmed);
    } catch {
      return { status: 'failed', reason: 'bad-output', edges: [], warnings: [`${id}: the scan produced a line that did not parse`] };
    }
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const [from, to] = pair;
    if (!wanted.has(from) || !wanted.has(to)) continue;
    const key = `${from}\u0000${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push([from, to]);
  }

  edges.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return { status: 'ok', reason: null, edges, warnings: [] };
}

const analyzer = { id, provides, requires, supports, run };

export default analyzer;

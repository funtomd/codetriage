// Detection of the optional external tools, in one place. It lives outside `src/core`
// because it names the tools; the core judges analyzers, not specific binaries. Every
// function takes the runtime port and never throws.

export const PYTHON_INTERPRETERS = Object.freeze([
  { file: 'python3', prefix: [] },
  { file: 'python', prefix: [] },
  { file: 'py', prefix: ['-3'] },
]);

// The first interpreter that answers `--version`, or null. Probe order matches the
// Python import adapter.
export function findPython(runtime, cwd) {
  for (const interpreter of PYTHON_INTERPRETERS) {
    let probe;
    try {
      probe = runtime.execFile(interpreter.file, [...interpreter.prefix, '--version'], { cwd });
    } catch {
      continue;
    }
    if (probe && probe.status === 0) return interpreter;
  }
  return null;
}

// Whether `python -m lizard` is available for this interpreter.
export function hasLizard(runtime, interpreter, cwd) {
  if (!interpreter) return false;
  try {
    return runtime.execFile(interpreter.file, [...interpreter.prefix, '-m', 'lizard', '--version'], { cwd }).status === 0;
  } catch {
    return false;
  }
}

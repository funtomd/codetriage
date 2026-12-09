// Detection of the optional external tools, in one place, so the lizard adapter,
// `doctor`, `setup` and the postinstall probe all agree. It lives outside `src/core`
// because it names the tools; the core judges analyzers, not specific binaries.
// Every function takes the runtime port and never throws.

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

// Whether a node peer is present: in the target's node_modules or on the PATH.
export function hasNodeTool(runtime, root, name) {
  const windows = runtime.sep === '\\';
  const local = runtime.join(root, 'node_modules', '.bin', windows ? `${name}.cmd` : name);
  if (runtime.exists(local)) return true;
  try {
    return runtime.execFile(windows ? 'where' : 'which', [windows ? `${name}.cmd` : name]).status === 0;
  } catch {
    return false;
  }
}

// The command string that installs a tool, for doctor / setup / postinstall.
export function installHint(tool, interpreter) {
  if (tool === 'lizard') {
    const py = interpreter ? [interpreter.file, ...interpreter.prefix, '-m'].join(' ') : 'python -m';
    return `${py} pip install --user lizard`;
  }
  if (tool === 'python') return 'install Python 3 from https://www.python.org/downloads/';
  if (tool === 'dependency-cruiser') return 'npm i -D dependency-cruiser';
  if (tool === 'jscpd') return 'npm i -D jscpd';
  return '';
}

// Detections of the optional external tools, in one place. It lives outside
// `src/core` because it names the tools; the core judges analyzers, not specific
// binaries. Every function takes the runtime port and never throws.

// node resolves a package by walking `node_modules` up from the importing file, and
// npm hoists: our own dependencies normally sit one or more levels ABOVE our package
// directory, so `<package>/node_modules/...` usually does not exist after a normal
// install. Every place a package could be under any of `starts`, nearest first.
export function nodeModulesPaths(runtime, start, segments) {
  const places = [];
  let current = runtime.resolve(start);
  for (;;) {
    places.push(runtime.join(current, 'node_modules', ...segments));
    const parent = runtime.dirname(current);
    if (parent === current) return places;
    current = parent;
  }
}

// The first existing place for `segments` (e.g. ['.bin', 'depcruise.cmd'] or
// ['typescript', 'package.json']) under any of `starts`, or null.
export function findInNodeModules(runtime, starts, segments) {
  for (const start of starts) {
    for (const place of nodeModulesPaths(runtime, start, segments)) {
      if (runtime.exists(place)) return place;
    }
  }
  return null;
}

export const PYTHON_INTERPRETERS = Object.freeze([
  { file: 'python3', prefix: [] },
  { file: 'python', prefix: [] },
  { file: 'py', prefix: ['-3'] },
]);

// Candidates to probe for one interpreter name. On Windows the executable path can
// resolve to an "App Execution Alias" — a 0-byte stub in WindowsApps that answers
// with a Store prompt written straight to our own stderr and status 9009. Skip a
// zero-byte shim before launching it, and keep the full path of the real binary so
// the later probes do not land on the stub again through PATH.
function candidates(runtime, name, windows) {
  if (!windows) return [name];
  let where;
  try {
    where = runtime.execFile('where', [name]);
  } catch {
    return [name];
  }
  if (!where || where.status !== 0) return [name];
  const paths = String(where.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((path) => {
      // A launcher stub cannot even be stat'ed (EACCES) or is a zero-byte file;
      // launching one writes its prompt into our stderr and returns 9009.
      try {
        return runtime.stat(path).size > 0;
      } catch {
        return false;
      }
    });
  return paths;
}

// The first interpreter that answers `--version`, or null. Shared by the adapter,
// doctor, setup and postinstall so the probe order is defined once.
export function findPython(runtime, cwd) {
  const windows = runtime.sep === '\\';
  for (const interpreter of PYTHON_INTERPRETERS) {
    for (const file of candidates(runtime, interpreter.file, windows)) {
      let probe;
      try {
        probe = runtime.execFile(file, [...interpreter.prefix, '--version'], { cwd });
      } catch {
        continue;
      }
      if (probe && probe.status === 0) return { file, prefix: interpreter.prefix };
    }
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

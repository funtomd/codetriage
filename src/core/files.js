// The candidate walk and the language map: which files of a repository the core
// looks at, and in which language. Repository-relative POSIX paths in byte order,
// unsupported languages and the default vendor/build/cache/dot directories skipped.

export const LANGUAGE_BY_EXTENSION = Object.freeze({
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.vue': 'vue',
  '.py': 'python',
});

export const SUPPORTED_LANGUAGES = Object.freeze(['typescript', 'javascript', 'vue', 'python']);

// Directories never walked, whatever the configuration says.
export const DEFAULT_IGNORE_DIRS = Object.freeze([
  'node_modules',
  'vendor',
  'build',
  'dist',
  'out',
  'cache',
  'coverage',
]);

const DEFAULT_IGNORE = new Set(DEFAULT_IGNORE_DIRS);

// The language of a file from its extension, or null when it is outside the map.
export function languageOf(fileName) {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return null;
  const extension = fileName.slice(dot).toLowerCase();
  return LANGUAGE_BY_EXTENSION[extension] ?? null;
}

function compareBytes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function ignoredDir(name, relativePath, configured) {
  if (name.startsWith('.')) return true; // .git, .cache, any hidden directory
  if (DEFAULT_IGNORE.has(name)) return true; // node_modules, vendor, build, cache ...
  for (const pattern of configured) {
    const prefix = pattern.replace(/\/\*\*$/, '').replace(/\/+$/, '');
    if (prefix === name) return true;
    if (prefix === relativePath) return true;
  }
  return false;
}

// Walk `root` and return [{ path, language }] for every supported candidate file,
// sorted by path in byte order. `options.ignore` adds configuration globs; a raw
// entry ending in "/**" skips that directory subtree.
export function walk(runtime, root, options = {}) {
  const configuredIgnore = Array.isArray(options.ignore) ? options.ignore : [];
  const results = [];
  const seenFiles = new Set();
  const visitedDirs = new Set();

  function visit(absoluteDir, relativeDir) {
    let visitKey;
    try {
      visitKey = runtime.realpath(absoluteDir);
    } catch {
      visitKey = absoluteDir;
    }
    if (visitedDirs.has(visitKey)) return; // a directory reached twice is walked once
    visitedDirs.add(visitKey);

    let entries;
    try {
      entries = runtime.readdir(absoluteDir);
    } catch {
      return; // an unreadable directory yields no candidates
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const childAbsolute = runtime.join(absoluteDir, entry.name);
      const childRelative = relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`;
      if (entry.directory) {
        if (ignoredDir(entry.name, childRelative, configuredIgnore)) continue;
        visit(childAbsolute, childRelative);
      } else if (entry.file) {
        const language = languageOf(entry.name);
        if (language === null) continue; // outside the four languages of 0.1
        if (seenFiles.has(childRelative)) continue; // the same file reached twice
        seenFiles.add(childRelative);
        results.push({ path: childRelative, language });
      }
    }
  }

  visit(root, '');
  results.sort((a, b) => compareBytes(a.path, b.path));
  return results;
}

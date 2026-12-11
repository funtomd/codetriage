// The one folder fold (report=group and the graph page both read it): which folder a
// file belongs to, at the area and the module level. Extracted so the page's levels and
// the aggregate report cannot disagree about the same paths.

// A file's folder; a file at the root belongs to the root itself, written `.`.
export function dirOf(path) {
  const at = String(path).lastIndexOf('/');
  return at < 0 ? '.' : String(path).slice(0, at);
}

// The first `count` segments of a folder.
export function headSegments(dir, count) {
  if (dir === '.') return '.';
  return dir.split('/').slice(0, count).join('/');
}

// The area: the first two path segments.
export const areaOf = (path) => headSegments(dirOf(path), 2);

// The module: the first three segments. `src/modules/<name>` is exactly its first three
// segments whenever that folder exists, and `src/modules` itself when it has no <name>,
// so one rule covers both.
export const moduleOf = (path) => headSegments(dirOf(path), 3);

// The key a module group is reported under: `src/modules/<name>` by its own name, every
// other folder by its three-segment path. The same fold, a label an agent can read.
export function moduleKey(modulePath) {
  const match = /(?:^|\/)modules\/([^/]+)$/.exec(modulePath);
  return match === null ? modulePath : match[1];
}

export default { dirOf, headSegments, areaOf, moduleOf, moduleKey };

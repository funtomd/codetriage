// own/lines: the reference adapter. It reads each candidate file through the
// runtime port and reports the physical line count (loc) and the count of lines
// holding at least one non-whitespace character (rloc) for every language of 0.1.

import { SUPPORTED_LANGUAGES } from '../../core/files.js';

export const id = 'own/lines';
export const provides = ['loc', 'rloc'];

export function supports(language) {
  return SUPPORTED_LANGUAGES.includes(language);
}

// Count physical lines and non-blank lines. A byte-order mark is stripped first; a
// trailing newline does not add a phantom line; an empty file is zero lines.
export function countLines(text) {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (clean === '') return { loc: 0, rloc: 0 };
  const lines = clean.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const loc = lines.length;
  const rloc = lines.filter((line) => /\S/.test(line)).length;
  return { loc, rloc };
}

export async function run(context) {
  const values = {};
  const warnings = [];
  for (const file of context.files) {
    try {
      const text = context.runtime.readText(context.runtime.join(context.root, file));
      values[file] = countLines(text);
    } catch (error) {
      // A file that disappeared between the walk and the run is skipped, not fatal.
      warnings.push(`${id}: could not read ${file}: ${error.message}`);
    }
  }
  return { status: 'ok', reason: null, values, warnings };
}

const analyzer = { id, provides, supports, run };

export default analyzer;

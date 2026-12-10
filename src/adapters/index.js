// The one place the built-in analyzers are named and listed. The core receives
// this list as an argument and imports no adapter; adding an analyzer is a new
// directory here plus one entry.

import lines from './lines/index.js';
import dependencyCruiser from './dependency-cruiser/index.js';
import pythonImports from './python-imports/index.js';
import jscpd from './jscpd/index.js';
import lizard from './lizard/index.js';
import cycles from './cycles/index.js';

// Producers (no graph requirement) first, the graph consumer last; the registry
// orders by capability, so this order is only the declared set.
export const builtinAnalyzers = [lines, dependencyCruiser, pythonImports, jscpd, lizard, cycles];

export default builtinAnalyzers;

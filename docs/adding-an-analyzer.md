# Adding an analyzer

Adding an analyzer is **a new directory, one entry in the adapter list, and one test**. No core file,
no consumer and no schema field changes: the core receives the analyzer list as an argument and imports
no adapter, and the field the analyzer fills either already exists in `metrics/v1` or needs a schema
minor version (the only case where `metrics/v1` changes at all).

The worked example adds `own/complexity-estimate`, which fills `max_cx_per_fn` for TypeScript.

## 1. The adapter and its test

Create `src/adapters/complexity-estimate/index.js` with the `Analyzer` shape from
`contracts/analyzer.md`: an `id`, a non-empty `provides`, a `supports(language)` predicate and a
`run(context)` that returns an `AnalyzerResult`.

```js
export const id = 'own/complexity-estimate';
export const provides = ['max_cx_per_fn'];

export function supports(language) {
  return language === 'typescript' || language === 'javascript';
}

export async function run(context) {
  const values = {};
  for (const file of context.files) {
    const source = context.runtime.readText(context.runtime.join(context.root, file));
    values[file] = { max_cx_per_fn: highestBranchCount(source) };
  }
  return { status: 'ok', reason: null, values };
}

const analyzer = { id, provides, supports, run };
export default analyzer;
```

Rules the adapter must obey:

- it **never** writes to stdout, never calls `process.exit`, and never throws for an environment that
  is merely missing — it returns a `status` of `unavailable` or `degraded` with a `reason` instead;
- it reaches the filesystem or a child process **only** through `context.runtime`;
- it returns `values` keyed by repository-relative POSIX path, and a non-`null` value never overwrites
  an earlier non-`null` value inside the same run.

Create `test/adapters/complexity-estimate.test.js` with one test per behaviour, driven by a fixture
repository and a hand-written runtime, so the adapter is proven with and without its tool available.

## 2. One entry in the adapter list

In `src/adapters/index.js`, add the import and one entry to `builtinAnalyzers`:

```js
import complexityEstimate from './complexity-estimate/index.js';

export const builtinAnalyzers = [lines, dependencyCruiser, pythonImports, jscpd, cycles, complexityEstimate];
```

That list is the only place an analyzer name may appear outside its own directory; the registry orders a
graph consumer after the graph producers, so placement in the array is not load-bearing.

## 3. The fixture

Add the two or three files the test reads under `test/fixtures/cx-ts/`. A fixture that needs an install
is not a fixture — keep it plain, with no peer dependency.

## Why nothing else changes

- **The core never imports an adapter.** `src/core/slice.js` receives `analyzers` as an argument and
  runs them through the guard; adding one is not a core edit.
- **The registry guards the contract.** `src/core/registry.js` refuses a conflict before any analyzer
  runs, so two adapters cannot silently claim one field for one language.
- **The output is normalised.** Adapter output becomes `{ path, field: value }`, sorted before merging,
  so a new adapter cannot make the artifacts non-deterministic.
- **A test enforces the boundary.** `test/conformance.test.js` reads `src/core/**` and fails if any
  analyzer id appears there, which is what keeps "add an analyzer" a new file rather than a core change.

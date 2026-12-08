# Contract: analyzer

The one interface every analyzer implements and the core depends on. An analyzer is an object; the core never
imports an adapter's internals, and an adapter never imports another adapter. Adding an analyzer is a new file
in `src/adapters/`, one entry in the adapter list beside them and one fixture test — nothing else.

## Interface

```js
/**
 * @typedef {object} Analyzer
 * @property {string} id                       stable identity and registry key, e.g. "own/cycles"
 * @property {Field[]} provides                the metrics this analyzer owns
 * @property {Capability[]} [requires]         capabilities it consumes from other analyzers, e.g. ["graph"]
 * @property {(language: string) => boolean} supports
 * @property {(context: AnalyzerContext) => Promise<AnalyzerResult>} run
 */

/**
 * @typedef {object} AnalyzerContext
 * @property {string} root                     absolute path of the target repository
 * @property {string[]} files                  candidate files, repository-relative POSIX paths, sorted
 * @property {Map<string, string>} languages   file -> language
 * @property {object} options                  { minTokens, timeoutMs }
 * @property {Runtime} runtime                 fs, process and temp access (src/core/runtime.js)
 * @property {object} inputs                   capability results, e.g. { graph: { edges: [[from, to]] } }
 */

/**
 * @typedef {object} AnalyzerResult
 * @property {"ok"|"degraded"|"unavailable"|"failed"} status
 * @property {string|null} reason              a code from the table below, or null when status is "ok"
 * @property {Object<string, Object<string, number|boolean>>} [values]  path -> field -> value
 * @property {Array<[string, string]>} [edges]                   [importer, imported]
 * @property {Array<{kind: string, members: string[]}>} [cycles]
 * @property {Array<{a: Range, b: Range, lines: number, tokens: number}>} [clones]
 * @property {string[]} [warnings]             human-readable, printed to stderr
 */
```

`Field` is one of `loc`, `rloc`, `dup_lines`, `in_cycle`, `complexity`, `logic_complexity`, `max_cx_per_fn`,
`long_method` — the eight metrics a record can carry besides `v`, `path` and `language`. `path` and `language`
come from the walk and are not claimable; `loc` and `rloc` are claimable and are owned by `own/lines`, which
ships inside the package and needs no peer dependency. A record whose line counter is disabled by configuration
carries `null` for both. `Capability` is `graph` today: an analyzer that declares `requires: ["graph"]` runs
after the analyzers that produce edges, and receives their merged edges in `context.inputs.graph.edges`.

`run` is called through `src/core/guard.js`, which is the only caller an adapter may assume: one call per run,
one timeout, one try/catch. An adapter never writes to stdout, never calls `process.exit`, and never throws for
an environment that is merely missing — it returns a status instead. A throw is treated as a failure with
reason `threw`, which is correct but loses the reason a user needs, so returning a status is the rule.

## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | unique across the registry; two adapters may not share one |
| `provides` | Field[] | yes | non-empty; ownership is exclusive per language |
| `supports` | function | yes | receives a language name; an unsupported language means the adapter does not run |
| `run` | function | yes | receives one context and resolves to one result |
| `context.files` | string[] | yes | the candidate list, already filtered and sorted by the core |
| `context.inputs.graph` | object | no | present only for an analyzer that requires `graph` |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `result.status` | `ok` / `degraded` / `unavailable` / `failed` | `ok` means the contract was honoured; anything else means the fields stay `null` |
| `result.values[path][field]` | number / boolean | a fact for one candidate file; unknown paths are ignored, not an error |
| `result.edges` | pairs of paths | a graph producer's facts, consumed by a `requires: ["graph"]` analyzer |
| `result.cycles` | groups | a graph consumer's groups, surfaced by `cycles()` and by the page |
| `result.clones` | pairs with line ranges | a duplication analyzer's facts, surfaced by `duplicates(path?)` |
| `result.warnings` | string[] | one sentence per anomaly a human should read |

## Errors

Statuses and reasons the guard records. None of them fails the command: the fields they own are `null` and the
slice still exits 0.

| Code | Condition | Exit |
| --- | --- | --- |
| `binary-missing` | the analyzer's executable is neither in the target's `node_modules/.bin` nor on `PATH` (raised by the adapter) | 0 |
| `interpreter-missing` | a Python analyzer found no interpreter on `python3`, `python` or `py -3` (raised by the adapter) | 0 |
| `no-modules` | the analyzer ran and reported nothing to analyse, which is a degraded result and never a clean one (raised by the adapter) | 0 |
| `exit-nonzero` | the analyzer process ended with a non-zero status (raised by the guard) | 0 |
| `bad-output` | the analyzer produced output that does not parse as its declared format (raised by the adapter) | 0 |
| `timeout` | the analyzer exceeded its timeout and was abandoned (raised by the guard) | 0 |
| `threw` | the adapter itself threw instead of returning a status (raised by the guard) | 0 |
| `E_REGISTRY_CONFLICT` | two enabled analyzers claim one field for one language | 2 |
| `E_CONFIG` | the configuration names an unknown analyzer, key or adapter module | 2 |

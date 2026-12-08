# Architecture: codetriage-mvp

How the behaviour in `intent.md` is built: the components that carry it, the data it keeps, the failures it
reports, the command surface it exposes, what it does to existing data and how it is proven.

The product is a **core** that unifies analyzers, so that a new analyzer is a new adapter and never a change
to the core or to a consumer. Everything below serves that sentence.

## Components

| Component | Path | Responsibility |
| --- | --- | --- |
| CLI entry | `bin/codetriage.js` | resolves `src/cli.js`, exits with its code, nothing else |
| CLI surface | `src/cli.js` | parses the command line, dispatches `slice` and `mcp`, maps an error to its exit code |
| Slice command | `src/commands/slice.js` | runs the core, writes the two artifacts, prints warnings to stderr |
| MCP command | `src/commands/mcp.js` | starts the stdio server on the slice of one root |
| Error model | `src/errors.js` | one class per refusal, each with a stable code |
| Analyzer contract | `src/core/analyzer.js` | the `Analyzer`, `AnalyzerContext` and `AnalyzerResult` shapes, and the assertion that checks one |
| Registry | `src/core/registry.js` | which analyzers run for which language, from the list it receives plus the configuration file |
| Failure guard | `src/core/guard.js` | runs one analyzer with a timeout and turns any failure into a typed result |
| Configuration | `src/core/config.js` | reads and validates the optional configuration file |
| File walk | `src/core/files.js` | the candidate file list and the language map |
| Slice | `src/core/slice.js` | the join: adapter results merged into one per-file model plus cycles and clone pairs |
| Ranker | `src/core/rank.js` | pure ranking over the slice and a ranking spec |
| Serializer | `src/core/serialise.js` | canonical NDJSON, deterministic |
| Runtime ports | `src/core/runtime.js` | filesystem, process and temp access, so every other module is testable in memory |
| Library entry | `src/index.js` | `slice`, `rank`, `toNdjson` — the public API the two commands shell over |
| Adapter list | `src/adapters/index.js` | the one place the five built-in adapters are named and listed; the core receives this list as an argument and imports no adapter |
| Adapters | `src/adapters/*` | one directory per analyzer, no cross-import between them |
| Consumers | `src/consumers/*` | the HTML renderer and the MCP server, each a pure function over a slice |

```text
src/
├── index.js                     # library entry: slice, rank, toNdjson
├── cli.js                       # argument parsing and dispatch
├── errors.js                    # the refusal codes of the Error Model table
├── commands/
│   ├── slice.js                 # slice command: core + artifacts
│   └── mcp.js                   # mcp command: stdio server
├── core/
│   ├── analyzer.js              # the Analyzer contract and its assertion
│   ├── registry.js              # the enabled analyzers of a given list, plus the configuration
│   ├── guard.js                 # timeout, typed failure, never throws
│   ├── config.js                # reads codetriage.config.json
│   ├── files.js                 # walk, ignore rules, language map
│   ├── slice.js                 # the join
│   ├── rank.js                  # the ranking formula
│   ├── serialise.js             # canonical NDJSON
│   └── runtime.js               # fs/process/temp ports
├── adapters/
│   ├── index.js                 # the five built-in adapters, named here and nowhere else
│   ├── lines/index.js           # own/lines: loc and rloc
│   ├── cycles/index.js          # own/cycles: graph consumer, in_cycle and cycle groups
│   ├── dependency-cruiser/index.js   # TS/JS/Vue graph
│   ├── jscpd/index.js           # duplicates
│   └── python-imports/
│       ├── index.js             # Python graph adapter
│       └── scan.py              # stdlib-only AST scanner
└── consumers/
    ├── html.js                  # triage.html
    └── mcp.js                   # the three tools over JSON-RPC
```

A module that reaches the outside world — the filesystem, a child process, the system temp directory —
receives that access through `src/core/runtime.js`. Nothing else in `src/` imports `node:fs` or
`node:child_process`, so every module except the runtime is testable with a fake runtime and no temp files.

### The core and its adapters

Five rules make the split hold in practice. Each one is a test, not a promise.

1. **Adding an analyzer is a new file, a registry entry and one test.** The worked example below lists exactly
   those three edits.
2. **A missing, broken or slow adapter yields `null` fields and a warning, never an aborted run.** The guard
   wraps every `run` call: a throw, a non-zero exit, unparsable output or a timeout becomes an
   `AnalyzerResult` with `status: "failed"` and a reason code. The core never rethrows and the exit code of a
   successful slice stays 0.
3. **Every adapter is testable against a tiny fixture repository**, with no network and no install beyond its
   own peer dependency; one conformance test proves the core plus two adapters work together.
4. **No analyzer-specific name reaches `metrics/v1`.** The schema has ten fields, each with one owning adapter
   per language and a meaning that survives replacing that adapter. A test reads `src/core/**` and fails when
   one of the analyzer ids appears in it.
5. **The core is usable as a library.** `import { slice } from "codetriage"` returns the `Slice` object; the
   CLI, the MCP server and the HTML page are thin shells over that one API.

**Merge rules — what wins when two adapters report the same field.** Ownership is exclusive per language, so
the question is normally answered before it is asked:

1. At registry construction, every enabled adapter's `provides` list is indexed by language. Two adapters
   claiming one field for one language is `E_REGISTRY_CONFLICT`, refused before any analyzer runs and before
   any artifact is written. A run never has two values to choose between.
2. Inside one adapter, a file's value is written once; a later entry for the same file does not overwrite a
   non-null earlier value (first non-null wins within one adapter).
3. A file an adapter does not report keeps `null` for that adapter's fields; `null` never overwrites a value.
4. A field whose owner did not run, degraded or failed is `null`, and `meta.analyzers` records which adapter
   and why. `null` therefore means "not measured", which is exactly what the schema claims.
5. A deliberate overlap is not silent: the configuration file may name a field's owner explicitly
   (`"owner": { "in_cycle": "own/cycles" }`), and that is the only mechanism that resolves a conflict.

### Worked example: add a new analyzer

The goal: add `own/complexity-estimate`, which fills `max_cx_per_fn` for TypeScript by counting branch
keywords per function. Exactly three edits, and nothing else:

| Edit | File | Content |
| --- | --- | --- |
| 1 | `src/adapters/complexity-estimate/index.js` (new) | an object with `id: "own/complexity-estimate"`, `provides: ["max_cx_per_fn"]`, `supports(language)` true for TypeScript and JavaScript, and `run(context)` returning `values` |
| 1 | `test/adapters/complexity-estimate.test.js` (new) | one test per behaviour, against a fixture under `test/fixtures/cx-ts/` |
| 2 | `src/adapters/index.js` | one entry in the list of built-in analyzers |
| 3 | `test/fixtures/cx-ts/` (new) | the two or three files the test reads |

No core file, no consumer and no schema field changes: the field already exists in `metrics/v1`, it is simply
`null` today. An adapter that introduces a *new* field needs a schema minor version, and that is the only case
where `metrics/v1` changes at all.

The list of built-in analyzers lives in `src/adapters/index.js` and nowhere else, because that list is the one
place a name may appear: the core receives it as an argument and never imports an adapter, which is what makes
"add an analyzer" a new file rather than a core edit. Of the five analyzers of 0.1, `dependency-cruiser` and
`jscpd` are optional peer dependencies the user installs, and `own/lines`, `own/cycles` and `own/python-imports`
ship inside the package and need nothing beyond a Python interpreter for the last one.

## Data Model

Two artifacts on disk, one in-memory model, no database.

**`metrics.ndjson`** — one JSON object per line, one line per file, schema `metrics/v1`. The canonical key
order is alphabetical, the same order every time: `complexity`, `dup_lines`, `in_cycle`, `language`, `loc`,
`logic_complexity`, `long_method`, `max_cx_per_fn`, `path`, `rloc`, `v`. Alphabetical order is chosen over the
declaration order of the README example because it is the one order a reader can generate without the schema
at hand, and the README example is corrected to match.

```json
{"complexity":null,"dup_lines":12,"in_cycle":true,"language":"typescript","loc":689,"logic_complexity":null,"long_method":null,"max_cx_per_fn":null,"path":"src/a/b.ts","rloc":581,"v":1}
```

Field meanings:

| Field | Type | Owner (`provides`) | Meaning |
| --- | --- | --- | --- |
| `v` | number | the serializer | the schema version, always `1` |
| `path` | string | the walk | repository-relative, POSIX separators, no leading `./` |
| `loc` | number | `own/lines` | physical lines in the file |
| `rloc` | number | `own/lines` | lines holding at least one non-whitespace character |
| `complexity` | number \| null | nobody in 0.1 | reserved: cyclomatic complexity of the file |
| `logic_complexity` | number \| null | nobody in 0.1 | reserved: cognitive complexity of the file |
| `max_cx_per_fn` | number \| null | nobody in 0.1 | reserved: highest complexity of one function |
| `long_method` | number \| null | nobody in 0.1 | reserved: functions above the long-method threshold |
| `in_cycle` | boolean \| null | `own/cycles` | true when the file is a member of an import cycle |
| `dup_lines` | number \| null | `jscpd` | distinct lines of the file covered by a clone |
| `language` | string | the walk | `typescript`, `javascript`, `vue` or `python` |

Every value is an integer, a boolean, a string or `null`; no float reaches the record, because the score is
computed at query time and never stored. Only `v`, `path` and `language` are never `null`: `loc` and `rloc` are
`null` only when the line counter itself is disabled by configuration, which is a deliberate act and not a
degraded environment.

**`triage.html`** — one self-contained file: inline styles, inline data, no script, no external reference. It
carries the counts, the analyzer status block, the ranking weights, the ranked table, the cycle groups and the
clone pairs. It is a rendering of the same slice, so it carries no fact the NDJSON does not and no fact the
NDJSON cannot carry (the analyzer status is the one exception, and that is why it is rendered).

**In memory** — `Slice`:

```js
{
  schema: 'metrics/v1',
  files: [FileMetrics],        // sorted by path, exactly the NDJSON rows without `v`
  cycles: [{ kind: 'module', members: [path] }],   // members sorted, group sorted by size then first member
  clones: [{ a: { path, start, end }, b: { path, start, end }, lines, tokens }],
  meta: {
    analyzers: [{ id, status, reason }],           // one entry per registered analyzer, status ok|degraded|unavailable|failed
    warnings: [string],                            // human-readable, printed to stderr and rendered
    ranking: { metric, weights, unavailable: [field] },
    counts: { files, cycles, clones }
  }
}
```

**Configuration** — an optional `codetriage.config.json` at the root of the target repository:

```json
{
  "include": ["**/*.ts", "**/*.py"],
  "ignore": ["generated/**"],
  "analyzers": { "jscpd": { "enabled": false }, "own/mine": { "module": "./tools/mine.js" } },
  "ranking": { "weights": { "rloc": 40, "dup_lines": 30, "in_cycle": 30 } },
  "owner": { "in_cycle": "own/cycles" }
}
```

Every key is optional; an unknown key, an unknown analyzer id or a module that cannot be imported is
`E_CONFIG`. The file is read from the target root, never from the caller's working directory, so two runs on
one repository cannot differ by environment.

### Determinism and serialisation

Determinism is a property of the writer, not of the analyzers: jscpd orders its clones by worker completion and
dependency-cruiser orders its modules by discovery, so the core normalises both.

- Candidate files sorted by `path` byte order before any adapter sees them.
- Adapter output normalised to `{ path, value }` and sorted before merging; clone pairs sorted by first path,
  first start, second path, second start; cycle members sorted; cycle groups sorted by size then first member.
- Paths normalised to POSIX separators, no leading `./`, no duplicate slash. jscpd reports `src\a.ts` on
  Windows and the adapter rewrites it.
- No timestamp, no duration, no absolute path and no host name in either artifact. Durations and paths go to
  stderr, where a snapshot does not see them.
- `JSON.stringify` with an explicitly built object in the canonical order — never `Object.keys` of a map that
  was filled in discovery order.
- UTF-8 without a byte-order mark, `\n` after every line including the last, an empty file list producing a
  zero-byte file rather than one empty line.

## Ranking

The order is the product, so the formula is stated here with its inputs and its weights, and the weights live
in configuration where a reader can change them.

```text
score(f) = Σ_k  w_k · n_k(f)  /  Σ_k w_k

n_rloc(f)            = min(1, rloc / 400)
n_dup_lines(f)       = rloc > 0 ? min(1, dup_lines / rloc) : 0
n_in_cycle(f)        = in_cycle === true ? 1 : 0
n_max_cx_per_fn(f)   = min(1, max_cx_per_fn / 20)
n_logic_complexity(f)= min(1, logic_complexity / 400)
n_long_method(f)     = min(1, long_method / 5)
```

| Weight | Default | Why this number |
| --- | --- | --- |
| `rloc` | 35 | size is how much code a fix touches; 400 real lines is the point where one file stops being reviewable in one sitting |
| `dup_lines` | 25 | duplication is counted as a share of the file, so a 30-line file cannot outrank a 600-line one by being wholly copied |
| `in_cycle` | 25 | a cycle blocks an acyclic refactor of every file in it, which is the highest-leverage structural fix available |
| `max_cx_per_fn` | 8 | the strongest single-function signal, but it arrives only with a complexity analyzer, and 20 is the usual "high" threshold |
| `logic_complexity` | 5 | overlaps `max_cx_per_fn` and is a per-file aggregate, so it weighs less |
| `long_method` | 2 | a count of long functions is the weakest of the six, and mostly duplicates the size term |

The weights are a judgement call, and they are written as one: the sum is 100 so a default can be read as
percentages, the ranking divides by the sum so a user's own weights need not sum to anything, and every
response carries the weights it used. In 0.1 four fields are `null` — `complexity`, `logic_complexity`, `max_cx_per_fn` and `long_method` — and three of them are weighted, so their terms are 0 and the effective maximum is 85 of 100; `meta.ranking.unavailable` names all four, and a reader can
tell a low score that means "healthy file" from one that means "not measured".

Ties are broken to a total order, because a ranking that reorders between runs is not a ranking: score
descending, then `in_cycle` true first, then `rloc` descending, then `path` ascending.

`complexity` is deliberately not a term of the score: it measures the same property as `logic_complexity` on a
whole file, and `max_cx_per_fn` already carries the signal that matters for one function. The field stays in the
schema because a caller may rank by it directly, which `worst_files("complexity", n)` does the moment an analyzer
fills it.

A single-metric ranking — `worst_files("dup_lines", n)` — sorts by that field descending with the same
tie-breaks, and **excludes** files whose value is `null` rather than ranking them as 0, reporting the excluded
count in the same response. Ranking an unmeasured file last would claim it is clean.

## Python resolver decision

**Choice: our own AST-based import resolver, shipped as a stdlib-only script.** Extension `.py` files are
parsed by Python's own `ast` module — no third-party package, no `pip install`, no network — and the script
prints edges as NDJSON on stdout.

Exact command, from the package root (`<pkg>` is the resolved package directory):

```sh
python3 -B -E -s <pkg>/src/adapters/python-imports/scan.py --root <repo>
```

- The candidate file list arrives on stdin as a JSON array of repository-relative POSIX paths, so the choice
  of what is a candidate file stays in one place: the walk in the core. The script never walks the tree.
- `-B` writes no `.pyc`, so the scan cannot litter the target repository with `__pycache__`; `-E` ignores
  `PYTHON*` environment variables; `-s` ignores the user site directory. A scan therefore depends on the
  interpreter and the files, and on nothing else.
- Interpreter probe order: `python3`, `python`, then `py` with the `-3` flag (Windows launcher). No interpreter
  is `status: "unavailable"`, reason `interpreter-missing`, and every Python file keeps `in_cycle: null`.
- Resolution: every `import` and `from … import` statement in the file, at any nesting depth, becomes an edge
  when its target resolves to a file of the candidate set. Dotted names are tried against a set of import
  roots — the repository root plus every directory that holds a package directory, which covers the `src/`
  layout — and a name resolves to `<name>.py` or `<name>/__init__.py`. Relative imports resolve against the
  importing file's package depth. A name that resolves to nothing outside the candidate set (the standard
  library, site-packages, a dynamic import) is not an edge and is not an error.
- **Fallback:** `grimp`, the graph library behind `import-linter`, driven by the same script shape
  (`python3 -c "import grimp; …"`), used only if the AST resolver leaves a resolution gap on the third target
  repository. It is deliberately not the first choice: it is a `pip install`, it still needs an interpreter,
  and it buys nothing the standard library does not give for module-level imports.

Measured on 2026-12-08 while this specification was written, with a throwaway probe over a package that has a
`src/` layout, relative imports two levels deep and a function-level import: 8 edges resolved, 0 unresolved, and
the cycle between `src/pkg/core.py` and `src/pkg/models.py` found. The probe is not part of the repository; the
fixture of task 8 reproduces it as a test, and the pilot run of task 14 is what finally proves it on a real
Python repository.

## Error Model

| Code | Condition | Exit |
| --- | --- | --- |
| `E_NO_INPUT` | the path argument is not a directory, or cannot be read | 2 |
| `E_USAGE` | the subcommand or a flag is unknown, or a flag lacks its value | 2 |
| `E_CONFIG` | the configuration file is unparsable, names an unknown key or analyzer, or names an adapter module that cannot be imported | 2 |
| `E_REGISTRY_CONFLICT` | two enabled analyzers claim one field for one language | 2 |
| `E_WRITE` | an artifact cannot be written to the directory `--out` names | 2 |
| `E_MCP_PROTOCOL` | a stdio frame is not a JSON-RPC 2.0 object | answered as a JSON-RPC error, the server keeps serving |

Exit code 1 is reserved for "a check found a problem" and is never produced in 0.1: a slice either succeeded
or the input was wrong. Every analyzer failure is a warning and a `null`, never an exit code.

## CLI Surface

| Command | Meaning | Exit |
| --- | --- | --- |
| `codetriage slice [path]` | run the core on `path` (default `.`) and write both artifacts into `--out` (default `path`) | 0, or 2 |
| `codetriage slice --out <dir>` | write the artifacts into another directory, created when missing | 0, or 2 |
| `codetriage slice --config <file>` | read a configuration file other than `<path>/codetriage.config.json` | 0, or 2 |
| `codetriage mcp [path]` | serve the three tools over stdio for the slice of `path` (default `.`), one slice computed lazily on the first call | 0, or 2 |
| `codetriage mcp --config <file>` | the same, with an explicit configuration file | 0, or 2 |
| `codetriage --help`, `codetriage --version` | usage and the package version | 0 |

`slice` prints one line per warning to stderr and nothing to stdout; `mcp` prints only JSON-RPC frames to
stdout. Both are usable in a pipe.

## Data Impact

- **Reads** the target repository's files and, when present, its `codetriage.config.json`.
- **Writes** exactly two files, `metrics.ndjson` and `triage.html`, into the directory `--out` names, which is
  the target repository root by default. Nothing else in the target repository is created, modified or
  deleted — not a cache, not a byte-code directory, not a lock file.
- **Writes elsewhere only in the operating system's temporary directory**, for the report file an analyzer
  insists on producing (dependency-cruiser's JSON, jscpd's JSON). Those files are removed after parsing, and
  they are written there precisely so that the target repository never sees them.
- **Upgrading** a snapshot: `metrics/v1` is additive only. Adding a field is a minor version, renaming or
  removing one is a major version, so an old `metrics.ndjson` stays readable by a new binary.
- No existing data of the user is deleted, moved or rewritten by any command.

## Testing

| Layer | Where | What proves it |
| --- | --- | --- |
| unit | `test/rank.test.js`, `test/serialise.test.js`, `test/files.test.js`, `test/registry.test.js`, `test/slice.test.js`, `test/cli.test.js` | one test per behaviour, named after the requirement it covers |
| adapter | `test/adapters/*.test.js` with a fixture repository under `test/fixtures/` | each adapter alone, against two or three files, with its peer dependency and without it |
| conformance | `test/conformance.test.js` | the core plus `own/lines` and `own/cycles` produce a slice with the documented fields, and the core names no analyzer |
| determinism | `test/determinism.test.js` | two runs in two different temporary directories produce byte-identical artifacts |
| consumer | `test/html.test.js`, `test/mcp.test.js` | a hand-built slice rendered to a page and served to a scripted JSON-RPC client |
| packaging | `test/packaging.test.js` | the manifest declares no `dependencies` and no `devDependencies`; `node --test` needs no install |
| pilot | `specs/codetriage-mvp/measurements/pilot.md` | the three repositories, their top-20, their timings and the degraded run |

Every adapter test runs twice where it can: once with the analyzer available (asserting facts) and once with
the runtime reporting it missing (asserting `null` and a warning). Determinism is asserted by re-running, never
by comparing against a stored golden file: a golden file would have to be regenerated on every legitimate
change, and the property under test is "the same input gives the same bytes", not "the output equals this
snapshot".

## Contracts

Public interfaces live under `contracts/`, one file per domain. Every file is named here, and no file is named
that does not exist:

- `contracts/metrics-v1.md` — the NDJSON record: its fields, the meaning of `null`, the canonical order and
  the stable properties a consumer may rely on.
- `contracts/analyzer.md` — the `Analyzer` contract, the registry, `AnalyzerResult` and the merge rules an
  adapter and the core both depend on.
- `contracts/cli.md` — the two commands, their flags, their stdout and stderr, and their exit codes.
- `contracts/mcp.md` — the three tools, their input schemas, their payloads and the JSON-RPC framing.

---
kind: heavy
status: in-progress
branch: feature/codetriage-mvp
started: 2026-12-08
shipped:
archived:
verdict: APPROVED
reviewed: 2026-12-08
blockers: 0
updated: 2026-12-08
---

# Intent: codetriage-mvp

An agent asked to "make this repository healthier" has to run four analyzers, read four output formats and
join them itself, and the answers are not comparable between repositories. This specification builds the
join and the ranking: one command turns a repository into a ranked list of files worth fixing first, and the
same in-memory model serves an MCP server an agent can call and one HTML page a human can open. Nothing is
re-analysed: the analyzers stay external, and this product is the core that unifies them.

## Scope

- The `codetriage` package: the `slice` command that writes `metrics.ndjson` and `triage.html`, and the `mcp`
  command that serves three tools over stdio.
- The `metrics/v1` record: its ten per-file fields, the meaning of `null`, and the canonical serialisation.
- The core as a registry of pluggable analyzers, with the five adapter families of 0.1: `dependency-cruiser`,
  `jscpd`, `own/lines`, `own/cycles` and `own/python-imports`.
- TypeScript, JavaScript, Vue single-file components and Python as the languages of 0.1.
- A library entry point that returns the slice in memory, so the two commands are thin shells over one API.
- The pilot acceptance run on three repositories of different stacks: `language-service` (NestJS/TypeScript),
  `admin-kanji` (Nuxt/Vue/TypeScript) and `traider-bot` (Python).

## Non-Goals

- Not an analyzer, a linter or a rule engine: `codetriage` never parses source for smells of its own, and the
  three `own/*` adapters only count lines, walk an import graph and group its cycles.
- No `ccsh`, no Java, no cognitive-complexity engine: `complexity` and `logic_complexity` are `null` in 0.1,
  and `max_cx_per_fn` and `long_method` are `null` with them.
- No SARIF, no database, no server, no telemetry and no network call of any kind, including an install-time
  fetch for an analyzer.
- Not a fixer: it ranks, it never edits a file of the target repository, and it writes nothing there except
  the two artifacts into the directory `--out` names.
- No framework-aware classification of cycles (`entity`, `module`, `other`): that hard-codes one project's
  layout, so 0.1 reports every cycle group as `module`.
- No Svelte, no Java/Kotlin, no Go, no C#: the language map of 0.1 is closed at four entries.
- No watch mode, no caching layer and no incremental run: a slice is one pass over the tree.

### Requirement 1: The slice command writes its two artifacts and nothing else

As a developer, I want one command to leave me the machine-readable and the human-readable result, so that I
can commit a snapshot and read the page without a second tool.

#### Acceptance Criteria

1. WHEN `codetriage slice <path>` runs on an existing directory THEN the command SHALL write `metrics.ndjson` and `triage.html` into the directory named by `--out`, defaulting to `<path>`, and exit with code 0 (check: `test/cli.test.js`).
2. WHEN `--out` names a directory that does not exist THEN the command SHALL create it before writing (check: `test/cli.test.js`).
3. WHEN `slice` finishes on a target repository THEN no file of that repository other than the two artifacts SHALL have been created, modified or deleted (check: `test/cli.test.js`).
4. WHEN the path argument names something that is not a directory, or cannot be read THEN the command SHALL exit with code 2, print `E_NO_INPUT` with the offending path on stderr, and write no artifact (check: `test/cli.test.js`).

### Requirement 2: One line per file, schema `metrics/v1`

As an agent, I want one fixed record per file, so that a single line answers every question about that file
and a diff between two commits is readable.

#### Acceptance Criteria

1. WHEN `metrics.ndjson` is written THEN every line SHALL be one JSON object carrying exactly `v`, `path`, `loc`, `rloc`, `complexity`, `logic_complexity`, `max_cx_per_fn`, `long_method`, `in_cycle`, `dup_lines` and `language`, with the keys in alphabetical order (check: `test/serialise.test.js`).
2. WHEN an analyzer that owns a field did not run, was absent, or failed THEN that field SHALL be `null`, and no field SHALL be written as `0` or `false` in its place (check: `test/slice.test.js`).
3. WHEN the import graph of a file's language is unknown THEN `in_cycle` SHALL be `null` and the file SHALL NOT be counted as cyclic (check: `test/adapters/cycles.test.js`).
4. WHEN the walk finds a file of a supported language THEN a line for it SHALL appear even when neither the import analyzer nor the duplication analyzer reported it, carrying `loc` and `rloc` from the built-in line counter and `null` in `in_cycle` and `dup_lines` (check: `test/slice.test.js`).
5. WHEN a file is not of a language in the 0.1 map THEN it SHALL NOT appear in `metrics.ndjson` at all (check: `test/files.test.js`).

### Requirement 3: The same commit produces the same bytes

As a maintainer, I want to commit the snapshot and diff it, so that a change in the numbers means a change in
the code.

#### Acceptance Criteria

1. WHEN the same repository state is sliced twice THEN the two `metrics.ndjson` files and the two `triage.html` files SHALL be byte-identical (check: `test/determinism.test.js`).
2. WHEN `metrics.ndjson` is written THEN the rows SHALL be sorted by `path` in byte order and the values SHALL be independent of the directory the repository is checked out in, of the clock and of the machine (check: `test/serialise.test.js`).
3. WHEN either artifact is written THEN it SHALL be UTF-8 with no byte-order mark and every line SHALL end with a single `\n`, including the last (check: `test/serialise.test.js`).

### Requirement 4: An absent analyzer is a missing number, never a failure

As a user who has installed only one of the analyzers, I want the tool to work and tell me what is missing, so
that a partial install is a smaller answer rather than an error.

#### Acceptance Criteria

1. WHEN an analyzer is not installed THEN its fields SHALL be `null`, a warning naming the analyzer and the reason SHALL appear on stderr, and the command SHALL exit with code 0 (check: `test/slice.test.js`).
2. WHEN an analyzer exits non-zero, prints output that cannot be parsed, or reports that it found no modules THEN its fields SHALL be `null`, its status SHALL be recorded, and the command SHALL still exit with code 0 (check: `test/registry.test.js`).
3. WHEN an analyzer runs longer than its timeout THEN it SHALL be abandoned, its fields SHALL be `null`, its status SHALL be `failed` with reason `timeout`, and the command SHALL exit with code 0 (check: `test/registry.test.js`).
4. WHEN `triage.html` is written THEN it SHALL list every registered analyzer with its status and, for a status other than `ok`, its reason (check: `test/html.test.js`).

### Requirement 5: The core is a registry, and a new analyzer is a new file

As the maintainer of the product, I want a new analyzer to be an adapter plus a registry entry plus one test,
so that the eighth analyzer does not touch the core or the consumers.

#### Acceptance Criteria

1. WHEN the configuration disables an analyzer THEN that analyzer SHALL NOT run and its fields SHALL be `null` (check: `test/slice.test.js`).
2. WHEN the configuration adds an adapter module by path THEN that adapter SHALL run and its facts SHALL appear in the artifacts, with no change to any file outside `src/adapters/` and the configuration (check: `test/slice.test.js`).
3. WHEN two enabled analyzers claim the same metric for the same language THEN the command SHALL exit with code 2, report `E_REGISTRY_CONFLICT` naming both analyzers and the metric, and write no artifact (check: `test/registry.test.js`).
4. WHEN the configuration names an unknown analyzer or an unknown field THEN the command SHALL exit with code 2 with `E_CONFIG` and write no artifact (check: `test/registry.test.js`).
5. WHEN the core source files are read THEN no file outside `src/adapters/` SHALL name a specific analyzer or a fact that only one of them produces (check: `test/conformance.test.js`).

### Requirement 6: The ranking is a stated decision

As an agent that must fix files in order, I want the order to be explainable from the record itself, so that I
can defend what I did first.

#### Acceptance Criteria

1. WHEN files are ranked by the default metric THEN the order SHALL follow the composite score of the documented formula, and equal scores SHALL be ordered by cycle membership, then by `rloc`, then by `path` (check: `test/rank.test.js`).
2. WHEN a single field is ranked THEN a file whose value for that field is `null` SHALL be excluded from the ranking and the response SHALL say how many files were excluded (check: `test/rank.test.js`).
3. WHEN the configuration states weights THEN those weights SHALL be used, and when it states none THEN the documented default SHALL be used, with the weights that were used recorded in the page and in every ranking response (check: `test/slice.test.js`).

### Requirement 7: Python imports are resolved without an install

As a user with a Python repository, I want its cycles, so that the third stack of the pilot is not a blind spot.

#### Acceptance Criteria

1. WHEN a Python package imports by absolute name, by a relative name, or from a package layout under a source directory THEN the edge SHALL be resolved to the imported file (check: `test/adapters/python-imports.test.js`).
2. WHEN two Python files import each other directly or through a chain THEN `cycles()` SHALL report them as one group and their `in_cycle` SHALL be `true` (check: `test/slice.test.js`).
3. WHEN no Python interpreter can be found THEN the Python files SHALL carry `in_cycle: null`, a warning SHALL name the missing interpreter, and the command SHALL exit with code 0 (check: `test/adapters/python-imports.test.js`).
4. WHEN the Python scan runs THEN it SHALL write no file, and in particular no byte-code cache, into the target repository (check: `test/adapters/python-imports.test.js`).

### Requirement 8: Three MCP tools over stdio

As an agent, I want to ask the three questions directly, so that I do not have to read a file format first.

#### Acceptance Criteria

1. WHEN a client sends `initialize` THEN the server SHALL answer with a `protocolVersion`, a `capabilities` object carrying `tools`, and a `serverInfo` object (check: `test/mcp.test.js`).
2. WHEN a client sends `tools/list` THEN the server SHALL return exactly `worst_files`, `cycles` and `duplicates`, each with an input schema (check: `test/mcp.test.js`).
3. WHEN a client calls `worst_files` with a metric and a count THEN the answer SHALL be JSON text content in the same order as the ranking of the same slice in the CLI (check: `test/mcp.test.js`).
4. WHEN a client names an unknown tool or an argument outside its schema THEN the server SHALL answer with a JSON-RPC error object and keep serving the next request (check: `test/mcp.test.js`).
5. WHEN the server is running THEN stdout SHALL carry only JSON-RPC frames, and every diagnostic SHALL go to stderr (check: `test/mcp.test.js`).

### Requirement 9: One page, offline, no script tag from the network

As a human, I want to open the result without a build step or a browser extension, so that the by-product is
worth having.

#### Acceptance Criteria

1. WHEN `triage.html` is opened from disk THEN it SHALL render with no network access and reference no `http` or `https` resource (check: `test/html.test.js`).
2. WHEN `triage.html` is written THEN it SHALL carry the ranked table, the cycle groups with their chains, the clone pairs with their line ranges, and the analyzer status block (check: `test/html.test.js`).
3. WHEN the same slice is rendered twice THEN the two pages SHALL be byte-identical, with no timestamp or machine path in either (check: `test/html.test.js`).

### Requirement 10: One API, two thin shells

As a script author, I want the same numbers from the library, the command and the server, so that the three
cannot drift apart.

#### Acceptance Criteria

1. WHEN `slice` is imported from the package root and called on a repository THEN it SHALL return the in-memory slice whose serialisation equals the `metrics.ndjson` the command writes for the same repository (check: `test/slice.test.js`).
2. WHEN the package manifest is read THEN it SHALL declare neither `dependencies` nor `devDependencies`, the two external analyzers SHALL be optional peer dependencies, and the three built-in analyzers SHALL ship inside the package with no dependency of their own (check: `test/packaging.test.js`).
3. WHEN the test suite runs THEN it SHALL run on the Node.js LTS runtime with no install beyond Node itself (check: `test/packaging.test.js`).

### Requirement 11: The pilot gate holds on three stacks

As the owner, I want evidence on three real repositories before 0.1 is published, so that "meaningful top-20"
is measured rather than claimed.

#### Acceptance Criteria

1. WHEN the command runs on `language-service`, `admin-kanji` and `traider-bot` THEN each run SHALL exit with code 0, write both artifacts, and record its top-20 with the timings in `specs/codetriage-mvp/measurements/pilot.md` (check: `specs/codetriage-mvp/measurements/pilot.md`).
2. WHEN the command runs on a repository where no analyzer is installed THEN it SHALL exit with code 0, write both artifacts with `null` in the unmeasured fields, and name each missing analyzer on stderr (check: `specs/codetriage-mvp/measurements/pilot.md`).
3. WHEN the pilot evidence is read THEN every file in each top-20 SHALL be explainable by at least one of three facts of its own record — it is a member of a cycle, it has more than zero duplicated lines, or its `rloc` exceeds 400 — and the note SHALL name that fact for every entry; a repository with fewer than twenty such files lists every file it has (check: `specs/codetriage-mvp/measurements/pilot.md`).

# Tasks: codetriage-mvp

A task is a unit a single worker can finish and prove. Each block names the files it touches, what it outputs,
what it consumes and the tests that prove it. No two tasks output the same file, so every file has one owner.
Test scope is carried per task by `_Tests:` and there is no run-wide test mode: the specification asks for one
owning test per behaviour, boundary enumeration in the adapter tests, and no fuzz and no golden files.

- [x] 1. Package manifest, CLI shell and the error model
  - Files: `package.json`, `bin/codetriage.js`, `src/cli.js`, `src/errors.js`, `test/cli.test.js`, `test/packaging.test.js`
  - Outputs: `package.json`, `bin/codetriage.js`, `src/cli.js`, `src/errors.js`, `test/cli.test.js`, `test/packaging.test.js`
  - Inputs: none
  - The manifest declares the bin entry, the library export, the engine floor, the two optional peer
    dependencies and a test script, and declares no dependency and no development dependency at all. The CLI
    parses the two subcommands and their flags, resolves a command through a lazy import so a missing command
    module cannot break help, and turns one refusal into one code and one exit status. The packaging test reads
    the manifest and fails when a dependency key appears; the CLI test covers help, version, an unknown
    subcommand, a bare command that falls back to the working directory and a path that is not a directory.
  - _Type: backend_
  - _Requirements: 1.4, 10.2, 10.3_
  - _Tests: mvp_

- [x] 2. The analyzer contract, the registry and the failure guard
  - Files: `src/core/analyzer.js`, `src/core/registry.js`, `src/core/guard.js`, `src/core/config.js`, `test/registry.test.js`, `test/fixtures/fake-adapters.js`, `test/fixtures/config-invalid.json`, `test/fixtures/config-conflict.json`
  - Outputs: `src/core/analyzer.js`, `src/core/registry.js`, `src/core/guard.js`, `src/core/config.js`, `test/registry.test.js`, `test/fixtures/fake-adapters.js`, `test/fixtures/config-invalid.json`, `test/fixtures/config-conflict.json`
  - Inputs: none
  - The contract module carries the shapes of the analyzer, its context and its result, plus the assertion that
    refuses a malformed analyzer before it runs. The registry indexes every enabled analyzer by the fields it
    owns and by the language it supports, refuses a conflict before any analyzer runs, and orders a graph
    consumer after the graph producers; it receives the list of analyzers as an argument and imports none of
    them. The guard runs one analyzer under a timeout and converts a throw, a non-zero exit, bad output and a
    timeout into a typed result that names its reason. The tests use three fake analyzers, a hand-written runtime
    and two broken configurations.
  - _Type: backend_
  - _Requirements: 4.2, 4.3, 5.3, 5.4_
  - _Tests: mvp_

- [x] 3. The runtime ports, the candidate walk and the language map
  - Files: `src/core/files.js`, `src/core/runtime.js`, `test/files.test.js`, `test/fixtures/walk/src/a.ts`, `test/fixtures/walk/src/b.py`, `test/fixtures/walk/node_modules/c.js`, `test/fixtures/walk/notes.md`, `test/fixtures/walk/.cache/d.ts`
  - Outputs: `src/core/files.js`, `src/core/runtime.js`, `test/files.test.js`, `test/fixtures/walk/src/a.ts`, `test/fixtures/walk/src/b.py`, `test/fixtures/walk/node_modules/c.js`, `test/fixtures/walk/notes.md`, `test/fixtures/walk/.cache/d.ts`
  - Inputs: none
  - The runtime module is the only place that touches the filesystem, a child process or the system temporary
    directory, and it exposes them as the ports every other module receives. The walk returns the candidate
    files of a root as repository-relative POSIX paths in byte order, with the language of each one, skipping the
    vendor, build, cache and dot directories of the default ignore list and skipping a file whose language is
    outside the four of 0.1. The test enumerates the boundary cases: a nested vendor directory, a hidden cache
    directory, a Markdown file, a supported file at the root and the same file reached twice.
  - _Type: backend_
  - _Requirements: 2.5, 3.2_
  - _Tests: mvp_

- [x] 4. The ranker and the NDJSON serializer
  - Files: `src/core/rank.js`, `src/core/serialise.js`, `test/rank.test.js`, `test/serialise.test.js`, `test/fixtures/slice-sample.js`
  - Outputs: `src/core/rank.js`, `src/core/serialise.js`, `test/rank.test.js`, `test/serialise.test.js`, `test/fixtures/slice-sample.js`
  - Inputs: none
  - The ranker is a pure function of a slice and a weight table: the documented formula, the four-step tie-break
    and the single-field mode that excludes a null value and counts the exclusion. The serializer writes the
    canonical line, sorts the rows, and emits no byte-order mark and no float. The shared sample slice is a
    handful of files in memory, and the two test files cover the formula, the tie-break, the exclusion count,
    the key order, the row order and the trailing newline.
  - _Type: backend_
  - _Requirements: 2.1, 3.1, 3.3, 6.1, 6.2_
  - _Tests: mvp_

- [x] 5. The line-count adapter
  - Files: `src/adapters/lines/index.js`, `test/adapters/lines.test.js`
  - Outputs: `src/adapters/lines/index.js`, `test/adapters/lines.test.js`
  - Inputs: `src/core/analyzer.js`, `test/fixtures/walk`
  - The first adapter is the smallest one and the reference for the shape: it reads each candidate file through
    the runtime port and returns the physical line count and the count of lines holding a non-whitespace
    character, for every language of the map. The test covers an empty file, a file of blank lines, a file with
    a byte-order mark and a file that disappeared between the walk and the run.
  - _Type: backend_
  - _Requirements: 2.4_
  - _Tests: mvp_

- [x] 6. The dependency-cruiser adapter
  - Files: `src/adapters/dependency-cruiser/index.js`, `test/adapters/dependency-cruiser.test.js`, `test/fixtures/ts-graph/src/a.js`, `test/fixtures/ts-graph/src/b.js`, `test/fixtures/ts-graph/src/c.js`, `test/fixtures/ts-graph/package.json`
  - Outputs: `src/adapters/dependency-cruiser/index.js`, `test/adapters/dependency-cruiser.test.js`, `test/fixtures/ts-graph/src/a.js`, `test/fixtures/ts-graph/src/b.js`, `test/fixtures/ts-graph/src/c.js`, `test/fixtures/ts-graph/package.json`
  - Inputs: `src/core/analyzer.js`, `src/core/guard.js`
  - The adapter resolves the analyzer binary from the target repository and then from the executable path, runs
    it with its output written to a temporary file, and returns the resolved edges between candidate files. A
    missing binary, a non-zero exit and a report that cruised no module are three distinct results, and the last
    one is degraded rather than clean. The fixture uses plain JavaScript on purpose: the analyzer skips a
    TypeScript file unless the target repository has TypeScript installed, and a fixture that needs an install
    is not a fixture.
  - _Type: backend_
  - _Requirements: 4.1, 3.2_
  - _Tests: mvp_

- [x] 7. The cycle detector
  - Files: `src/adapters/cycles/index.js`, `test/adapters/cycles.test.js`
  - Outputs: `src/adapters/cycles/index.js`, `test/adapters/cycles.test.js`
  - Inputs: `src/core/analyzer.js`
  - The adapter consumes the edges another analyzer produced and owns cycle membership: one strongly connected
    component of two or more files, or a self-import, is one group with its members sorted, and every member
    carries a true membership. A language whose graph provider did not run leaves the membership null rather
    than false. The test covers a two-file cycle, a three-file chain in a cycle, a self-import, a diamond that
    is not a cycle, and the absent-graph case.
  - _Type: backend_
  - _Requirements: 2.3_
  - _Tests: mvp_

- [~] 8. The Python import adapter <!-- owner: conductor -->
  - Files: `src/adapters/python-imports/index.js`, `src/adapters/python-imports/scan.py`, `test/adapters/python-imports.test.js`, `test/fixtures/py-pkg/app.py`, `test/fixtures/py-pkg/src/pkg/__init__.py`, `test/fixtures/py-pkg/src/pkg/core.py`, `test/fixtures/py-pkg/src/pkg/models.py`, `test/fixtures/py-pkg/src/pkg/util.py`
  - Outputs: `src/adapters/python-imports/index.js`, `src/adapters/python-imports/scan.py`, `test/adapters/python-imports.test.js`, `test/fixtures/py-pkg/app.py`, `test/fixtures/py-pkg/src/pkg/__init__.py`, `test/fixtures/py-pkg/src/pkg/core.py`, `test/fixtures/py-pkg/src/pkg/models.py`, `test/fixtures/py-pkg/src/pkg/util.py`
  - Inputs: `src/core/analyzer.js`, `src/core/guard.js`
  - The scanner is a standard-library-only script: it reads the candidate list on standard input, parses each
    file with the interpreter's own abstract syntax tree and writes one edge per line, resolving absolute names,
    relative names and a package under a source directory. It runs with the flags that stop byte-code and
    environment leakage, so it writes nothing into the target. The adapter probes three interpreter names in
    order and reports a missing one as unavailable. The test covers a relative import, a two-level relative
    import, a source layout, a standard-library import that must stay unresolved, a syntax error in one file,
    the absent interpreter and the absence of a byte-code directory after a run.
  - _Type: backend_
  - _Requirements: 7.1, 7.3, 7.4_
  - _Tests: mvp_

- [ ] 9. The duplication adapter
  - Files: `src/adapters/jscpd/index.js`, `test/adapters/jscpd.test.js`, `test/fixtures/dup-js/one.js`, `test/fixtures/dup-js/two.js`
  - Outputs: `src/adapters/jscpd/index.js`, `test/adapters/jscpd.test.js`, `test/fixtures/dup-js/one.js`, `test/fixtures/dup-js/two.js`
  - Inputs: `src/core/analyzer.js`, `src/core/guard.js`
  - The adapter runs the analyzer into a temporary report directory, reads the clone pairs, and turns every pair
    into a duplicated-line count per file by taking the union of the ranges, so two clones over the same lines
    count once. The source text the report carries is dropped and never copied into an artifact. Paths arrive
    with the host separator and are normalised; pairs are sorted, because the analyzer's own order follows worker
    completion. The test covers a pair inside one file, a pair across two files, a report that is absent, and a
    binary that is missing.
  - _Type: backend_
  - _Requirements: 4.1, 2.2_
  - _Tests: mvp_

- [ ] 10. The HTML report
  - Files: `src/consumers/html.js`, `test/html.test.js`
  - Outputs: `src/consumers/html.js`, `test/html.test.js`
  - Inputs: `test/fixtures/slice-sample.js`
  - The renderer is a pure function from a slice to one string: inline styles, the counts, the analyzer status
    block with the reason of every analyzer that is not healthy, the weights that were used, the ranked table,
    the cycle groups and the clone pairs. It references nothing outside the file, carries no script, no
    timestamp and no absolute path, and sorts what it renders from the slice rather than from discovery order.
    The test asserts the absence of an external reference, the presence of each of the four blocks, and that two
    renders of one slice are byte-identical.
  - _Type: backend_
  - _Requirements: 4.4, 9.1, 9.2, 9.3_
  - _Tests: mvp_

- [ ] 11. The MCP server
  - Files: `src/consumers/mcp.js`, `test/mcp.test.js`
  - Outputs: `src/consumers/mcp.js`, `test/mcp.test.js`
  - Inputs: `test/fixtures/slice-sample.js`
  - The server answers a JSON-RPC line from a slice it holds in memory: initialize, the initialized
    notification, the tool list, a tool call and a ping. It validates every argument against its schema and
    answers an error frame for a malformed line, an unknown method, an unknown tool and an out-of-range count,
    then keeps serving. Nothing but a frame reaches standard output. The test drives it over a pair of in-memory
    streams and covers all five frames, the three tools, both error classes and the survival of a bad frame.
  - _Type: backend_
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_
  - _Tests: mvp_

- [ ] 12. The slice join, the two commands and the library entry
  - Files: `src/core/slice.js`, `src/adapters/index.js`, `src/commands/slice.js`, `src/commands/mcp.js`, `src/index.js`, `test/slice.test.js`
  - Outputs: `src/core/slice.js`, `src/adapters/index.js`, `src/commands/slice.js`, `src/commands/mcp.js`, `src/index.js`, `test/slice.test.js`
  - Inputs: `src/core/registry.js`, `src/core/files.js`, `src/core/runtime.js`, `src/core/rank.js`, `src/core/serialise.js`, `src/consumers/html.js`, `src/consumers/mcp.js`, `src/adapters/lines/index.js`, `src/adapters/cycles/index.js`, `src/adapters/dependency-cruiser/index.js`, `src/adapters/jscpd/index.js`, `src/adapters/python-imports/index.js`
  - This task is the join and the only place the pipeline is assembled: the adapter list that names the five
    analyzers and lives beside them, the run of the registry over the candidate files, the merge into one
    per-file model with cycles and clone pairs, the warnings, and the two commands that render and write. The
    library entry exports the slice function, the ranker and the serializer, and the two commands are shells
    over it. The test covers a run on the three fixture repositories, a disabled analyzer, an adapter added
    through configuration, a missing analyzer that leaves nulls, the equality between the library output and the
    written artifact, and the Python cycle reaching the cycle list.
  - _Type: backend_
  - _Requirements: 1.1, 1.2, 1.3, 2.4, 5.1, 5.2, 6.3, 7.2, 10.1_
  - _Tests: mvp_

- [ ] 13. The conformance and determinism proofs
  - Files: `test/conformance.test.js`, `test/determinism.test.js`, `test/fixtures/conformance/a.ts`, `test/fixtures/conformance/b.ts`, `test/fixtures/conformance/c.ts`
  - Outputs: `test/conformance.test.js`, `test/determinism.test.js`, `test/fixtures/conformance/a.ts`, `test/fixtures/conformance/b.ts`, `test/fixtures/conformance/c.ts`
  - Inputs: `src/core/slice.js`, `src/adapters/index.js`
  - The conformance test proves the core plus two adapters with no external analyzer at all: a small fixture of
    three TypeScript files, a slice built with only the line counter and the cycle detector on an injected edge
    set, and the documented fields asserted one by one. The same file reads the core sources and fails when one
    of the analyzer ids appears outside the adapter directory. The determinism test slices the fixture twice into
    two different temporary directories and compares the two artifacts byte for byte, rather than to a stored
    snapshot.
  - _Type: backend_
  - _Requirements: 2.1, 3.1, 5.5, 6.1_
  - _Tests: mvp_

- [ ] 14. The pilot acceptance run on three repositories
  - Files: `specs/codetriage-mvp/measurements/pilot.md`
  - Outputs: `specs/codetriage-mvp/measurements/pilot.md`
  - Inputs: `src/commands/slice.js`, `src/consumers/html.js`, `src/consumers/mcp.js`, `package.json`
  - The three peer analyzers are installed into a scratch directory outside every target repository and their
    binaries are put on the executable path for the run, so no target repository is modified. The command runs
    on the NestJS service, on the Nuxt application and on the Python bot, and the note records per repository:
    the exit code, the file count, the cycle count, the clone count, the elapsed time, the top twenty with the
    record of each file, and one degraded run with the analyzers absent that must still exit zero with nulls.
    The note states which analyzer was unavailable in each run.
  - _Type: docs_
  - _Requirements: 11.1, 11.2, 11.3_
  - _Tests: no_

- [ ] 15. The README and the guide to adding an analyzer
  - Files: `README.md`, `docs/adding-an-analyzer.md`
  - Outputs: `README.md`, `docs/adding-an-analyzer.md`
  - Inputs: `src/core/analyzer.js`, `src/adapters/index.js`
  - The README is corrected where the specification makes it more precise: the example record is rewritten in
    the canonical key order, the cycle tool no longer promises a framework classification, the analyzer list
    gains the three built-in ones, the optional peer dependencies and the degradation rule are stated, and the
    two commands match their real flags. The guide is the worked example of the architecture document: the
    three edits, the fixture, and the test that proves a new analyzer needs nothing else.
  - _Type: docs_
  - _Requirements: 5.2, 10.2_
  - _Tests: no_

## Verification

Run from the repository root before closing any task, and quote the failing lines when one of them fails.

```sh
node --test
node bin/codetriage.js --version
node bin/codetriage.js slice . --out .codetriage-self
speclevel check specs/codetriage-mvp
```

The pilot run of task 14 is proven by reading `specs/codetriage-mvp/measurements/pilot.md` against the three
repositories, not by a test: it is the acceptance evidence the owner reads before 0.1 is published.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3", "4"], "dependsOn": [] },
    { "id": 1, "tasks": ["5", "6", "7", "8"], "dependsOn": [0] },
    { "id": 2, "tasks": ["9", "10", "11"], "dependsOn": [1] },
    { "id": 3, "tasks": ["12", "13"], "dependsOn": [2] },
    { "id": 4, "tasks": ["14", "15"], "dependsOn": [3] }
  ],
  "after": { "13": ["12"] }
}
```

A task in a wave starts after every wave it depends on, and after every earlier wave when `dependsOn` is
absent. The `after` map states the order inside a wave, and the block order in this file follows the waves.
Task 13 proves the assembled pipeline, so it runs after task 12 in the same wave. Wave 4 is acceptance and
documentation: both tasks read only what the earlier waves produced, and neither is on the critical path of a
later build.

# codetriage

Agent-first code health: one command turns a repository into **a ranked list of files worth fixing
first**, and the same data into **an MCP tool an agent can call** — no server, no dashboard required.

> Status: pre-alpha. Nothing is published yet.

## Why

Existing tools each answer one question:

| tool | answers | leaves out |
|---|---|---|
| `dependency-cruiser` | what depends on what, where the cycles are | nothing about size or duplication |
| `jscpd` | where the duplicated code is | nothing about structure |
| `knip` | what is unused | nothing about complexity |
| `sonar` / CodeCharta | complexity, smells | needs a server, or an 18 MB JSON no agent can read |

An agent asked to "make this repo healthier" has to run four tools, read four formats and join them
itself — and the answers are not comparable across repositories. `codetriage` is the join and the
ranking, nothing else.

## What it produces

1. **`metrics.ndjson`** — one line per file, one schema, versioned `metrics/v1`, the eleven keys in
   this exact alphabetical order:

   ```
   {"complexity":null,"dup_lines":12,"in_cycle":true,"language":"typescript","loc":689,"logic_complexity":null,"long_method":null,"max_cx_per_fn":null,"path":"src/a/b.ts","rloc":581,"v":1}
   ```

   `null` means "this source was not run", never "zero". Rows are sorted by `path`, the file is UTF-8
   with no byte-order mark, and every line ends with one `\n`.

2. **`triage.html`** — the same data for a human: the counts, the analyzer status block (with the
   reason of every analyzer that is not `ok`), the ranking weights that were used, the ranked table,
   the cycle groups and the clone pairs. One self-contained file: inline styles, no script, no network
   reference, no timestamp, no machine path.

3. **MCP tool** (the primary interface), JSON-RPC 2.0 over stdio, one frame per line. One tool, `codetriage`,
   with a required `report` argument:

   | `report` | returns |
   |---|---|
   | `summary` | the project in one screen: file count by language, summed loc and rloc, cycle and clone counts, the unmeasured count per field, and every analyzer with its status and reason |
   | `files` (`metric?`, `n?`, `path?`) | the worst files by the composite score or a single metric, each record with its score, plus the weights, the total and the excluded count |
   | `file` (`path`) | one file: its `metrics/v1` record, composite score, rank position, cycle group, and a measured flag per nullable field |
   | `cycles` | cycle groups (kind `module`) with the member chain |
   | `duplicates` (`path?`) | clone pairs touching a path, with their line ranges |
   | `all` (`path?`) | every file row exactly as `metrics.ndjson` writes it — no score, no ranking — for an agent that ranks or processes the set itself (1439 rows ≈ 289 KB and 3090 rows ≈ 675 KB on the two pilot repositories) |

## The analyzers

Four ship inside the package and need no install — `own/lizard` is the exception that only needs a Python
interpreter with the `lizard` module, and its four fields stay `null` without one:

| id | provides | languages |
|---|---|---|
| `own/lines` | `loc`, `rloc` | all four |
| `own/lizard` | `complexity`, `logic_complexity`, `max_cx_per_fn`, `long_method` | typescript (`.ts`, `.mts`, `.cts`), tsx (`.tsx`, `.jsx`), javascript (`.js`, `.cjs`, `.mjs`), vue, python |
| `own/cycles` | `in_cycle` | all four (a graph consumer) |
| `own/python-imports` | the Python import graph | python |

The two npm analyzers are **dependencies, installed with the package** — nothing to add by hand:

| dependency | provides | languages |
|---|---|---|
| `dependency-cruiser` | the module graph | typescript, tsx, javascript, vue |
| `jscpd` | `dup_lines` and the clone pairs | all four |

What stays optional is Python 3 with lizard: only the four complexity fields depend on it, and a file whose
extension no lizard reader owns (`.tsx`/`.jsx` need the tsx reader, `.mts`/`.cts` are named explicitly) comes
back `null` with one warning — never a `0` that would read as "measured, no complexity".

The four complexity fields `own/lizard` fills, per file:

- `complexity` — **cyclomatic** complexity, the classic count: the sum of CCN over the file's functions;
- `logic_complexity` — **cognitive** complexity, the scale Sonar thresholds are written on: the sum of CogC;
- `max_cx_per_fn` — the highest **cyclomatic** complexity of any single function in the file (not a branch count and not a cognitive maximum);
- `long_method` — how many functions are longer than 10 NLOC (strictly greater; the 10 is an owner decision, not lizard's `-L` default of 1000).

`null` in any of them means "not measured"; `0` always means "measured, and genuinely zero". A file whose
extension no lizard reader owns stays `null` with one warning naming it.

The pagination is exactly the graph: `own/cycles` and any graph consumer run after the producers
`dependency-cruiser` and `own/python-imports`.

## External dependencies

| tool | provides | repository |
|---|---|---|
| dependency-cruiser | import graph, cycles | https://github.com/sverweij/dependency-cruiser |
| jscpd | duplicated lines, clone pairs | https://github.com/kucherenko/jscpd |
| lizard | cyclomatic and cognitive complexity | https://github.com/terryyin/lizard |
| Python 3 | runs lizard and the Python import scan | https://www.python.org/ |

`dependency-cruiser` and `jscpd` are dependencies of this package — installing `@funtomd/codetriage` fetches them, so
there is nothing to fetch by hand. So are the two transpilers the graph producer itself needs: `typescript`
(it parses and resolves the TypeScript, including the `paths` aliases of the target's tsconfig) and
`@vue/compiler-sfc` (without it every `.vue` module has no dependencies, so no Vue cycle is ever seen). The
postinstall script then checks Python and lizard: when either is missing
it prints what is missing, which fields that disables (`complexity`, `logic_complexity`, `max_cx_per_fn`,
`long_method`) and the exact command about to run, then asks **Install now? [Y/n]** — on yes it installs Python
with the platform's package manager (winget on Windows, brew on macOS, apt/dnf/pacman on Linux, never with
`sudo`) and then lizard, and verifies both. In CI or a non-interactive shell it prints that summary and installs
nothing. `codetriage setup` reruns this by hand after `--ignore-scripts` or a declined prompt; `codetriage doctor`
is read-only. `CODETRIAGE_SKIP_SETUP=1` skips it; `CODETRIAGE_YES=1` answers yes without asking. When a tool
stays absent its fields are `null` (never a failure) and a warning names it.

`postinstall` is only an opportunistic hook. npm 11.19 and later do not run install scripts unless they are
approved (`npm install-scripts approve @funtomd/codetriage`), so the same offer is made on the **first `slice` or `mcp`
run** instead: silently when everything is present, and with the same block, question and per-platform install
when something is missing. A decline is remembered under the cache directory (`codetriage/setup-declined`), so
the question is asked once; delete that file or run `codetriage setup` to be asked again. Nothing depends on
`postinstall` having run.

The same `setup` run (and the postinstall hook when npm runs it) registers this package's MCP server in the
coding agents it finds — opencode, Claude Code and Codex, each found by its command on `PATH` or its global
config directory. On a terminal it lists them with a checkbox each, all checked, and asks which ones to keep:
up/down or `k`/`j` move, `space` toggles, `a` toggles all, `enter` registers the checked ones, `ctrl+c` leaves
nothing selected and writes nothing. `--agents opencode,codex` skips the question; without a TTY, in CI or with
`CODETRIAGE_YES=1` the question is not asked and every agent found is registered, exactly as before. An agent
that is already registered is reported and nothing is written; an entry a person wrote is reported and left
alone; an agent left unchecked is never touched.

Beside the server entry every selected agent gets a `codetriage` skill at `<config root>/skills/codetriage/SKILL.md`,
so the agent knows to call the tool and how, and opencode also gets the slash command
`~/.config/opencode/commands/codetriage.md` — that is `/codetriage` in its command list. Claude Code and Codex
read the skill and have no command file here. The skill and the command follow the same rules as the server
entry: created when absent, reported when already ours, reported and left alone when a person's file differs.

CodeCharta and Sonar are deliberately not used — they need Java or a server; these stay a single binary (or a
Python module) an agent can run with no daemon.

## Design rules

- **Never re-analyse.** The npm analyzers are dependencies (installed with the package), not peers, and they
  stay external so their own releases can move; the built-in ones are small and self-contained.
  `dependency-cruiser` needs `typescript` (5.x) and `@vue/compiler-sfc` beside it to parse a TypeScript or Vue
  tree, and a `tsconfig.json`/`jsconfig.json` for path aliases (`@/…`) to resolve.
- **Graceful absence, but not silent.** A missing, broken or slow analyzer yields `null` fields, a
  warning on stderr and a recorded status. The single exception is a **missing import graph for a
  language that has cyclable files**: `in_cycle` stays `null` and `slice` exits non-zero (the graph
  "must not look clean") unless `--allow-degraded` is passed. Everything else keeps exit code `0`.
- **One schema, one version.** `metrics/v1` is a contract; adding a field is a minor version,
  renaming is a major one.
- **Deterministic.** Same repo, same commit → byte-identical NDJSON and HTML, so a snapshot can be
  committed and diffed.

## Non-goals

- not an analyzer, not a linter, not a rule engine;
- not a hosted service, no telemetry, no network access;
- not a dashboard product: the HTML is a by-product for humans;
- not a fixer: it ranks, it never edits code.

## Commands

The package is `@funtomd/codetriage`; the command it installs is `codetriage`.

```sh
npx @funtomd/codetriage slice [path] [--out <dir>] [--config <file>] [--allow-degraded]   # write metrics.ndjson + triage.html
npx @funtomd/codetriage mcp   [path] [--config <file>]                                     # serve the one report tool over stdio
npx @funtomd/codetriage --help
npx @funtomd/codetriage --version

codetriage slice [path] [--out <dir>] [--config <file>] [--allow-degraded]   # the same, once installed globally
codetriage mcp   [path] [--config <file>]
codetriage --help
codetriage --version
```

`path` defaults to `.`, so `codetriage slice` slices the working directory. `--out` defaults to
`path`. The configuration file defaults to `<path>/codetriage.config.json` and is optional. `slice`
writes nothing to stdout (so it pipes cleanly); its warnings and a summary line go to stderr. A degraded
import graph makes `slice` exit non-zero; pass `--allow-degraded` to accept it and exit `0`.

## Configuration

An optional `codetriage.config.json` at the target root:

```json
{
  "include": ["**/*.ts", "**/*.py"],
  "ignore": ["generated/**"],
  "analyzers": { "jscpd": { "enabled": false }, "own/mine": { "module": "./tools/mine.js" } },
  "ranking": { "weights": { "rloc": 40, "dup_lines": 30, "in_cycle": 30 } },
  "owner": { "in_cycle": "own/cycles" }
}
```

Every key is optional. An unknown key, an unknown analyzer id or field, or a module that cannot be
imported is `E_CONFIG` (exit 2). `owner` resolves a deliberate overlap between two analyzers; without
it, two enabled analyzers claiming one field for one language is `E_REGISTRY_CONFLICT` (exit 2).

## Pilot gate before 0.1

Not published until it produces a meaningful top-20 on three repositories with different stacks
(NestJS/TypeScript, Nuxt/Vue, Python) and degrades correctly — exit `0` with `null` fields and a
warning — when `dependency-cruiser` or `jscpd` is missing.

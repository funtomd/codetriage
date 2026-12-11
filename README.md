<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/codetriage-lockup-dark.svg">
    <img src="assets/brand/codetriage-lockup-light.svg" alt="codetriage" width="420">
  </picture>
</p>

# codetriage

[![npm version](https://badgen.net/npm/v/@funtomd/codetriage)](https://www.npmjs.com/package/@funtomd/codetriage)
[![tests](https://github.com/funtomd/codetriage/actions/workflows/test.yml/badge.svg)](https://github.com/funtomd/codetriage/actions/workflows/test.yml)
[![license](https://badgen.net/npm/license/@funtomd/codetriage)](LICENSE)

Ranks the files of a repository by how much they need fixing, and serves the same ranking to a coding
agent as an MCP tool.

## At a glance

| | |
|---|---|
| Package | `@funtomd/codetriage`, MIT, published on npm |
| Interfaces | MCP tool `codetriage` (stdio, JSON-RPC 2.0); `codetriage slice`; three files on disk |
| Languages | TypeScript, JavaScript, Vue, Python |
| Output | `metrics.ndjson` (schema `metrics/v1`, one line per file), `triage.html`, one self-contained page with the picture and the tables, and `report.md`, the same tables as compact Markdown |
| Requires | Node `^22.12`, `^24` or `>=26`; Python 3 with `lizard` is optional |
| Writes | `metrics.ndjson`, `triage.html` and `report.md` into `--out` (default `./.codetriage`). Agent configs, the skill and command, and a manifest in the user cache only when `setup` or the first-run offer does it |
| Network | none at runtime, no telemetry; `npx` fetches the package and the optional installer fetches Python |
| Exit codes | `0` ok, `1` degraded import graph, `2` refusal (`E_USAGE`, `E_NO_INPUT`, `E_CONFIG`, `E_REGISTRY_CONFLICT`, `E_WRITE`) |

## What it answers

- **Which file to fix first.** One ranked list over the whole repository, by a composite score with
  visible weights.
- **Why that file.** Per file: size, duplication, cycles, and four complexity fields, each measured or
  explicitly `null`.
- **Did my change make it worse.** The output is deterministic, so a committed `metrics.ndjson` turns
  the question into a diff.

The analyzers that produce these numbers each cover one axis (`dependency-cruiser` the import graph,
`jscpd` duplication, `lizard` complexity). None of them ranks, and none shares a format with the others.
`codetriage` runs them, joins the results into one schema and ranks the files. It never edits code.

## Quick start

```sh
npx @funtomd/codetriage slice            # slice the current directory; artifacts go to ./.codetriage
npx @funtomd/codetriage slice ../repo    # any path; the artifacts still go to ./.codetriage here
npx @funtomd/codetriage slice ../repo --out /tmp/triage   # --out is the exception: name your own directory
npx @funtomd/codetriage doctor           # which analyzers resolved, and what to do about the rest
```

`slice` writes `metrics.ndjson`, `triage.html` and `report.md` into `--out` (default: `./.codetriage`
beside where you ran the command, created if missing, so nothing lands in the repository root). It
prints nothing to stdout, so it pipes; warnings and one summary line go to stderr, naming the
directory it wrote to:

```
1411 files, 4 cycles, 925 clone pairs written to .codetriage in 6988 ms
```

A slice of a large repository takes a minute or more, so on a terminal a spinner names the stage it
is on and counts the seconds — `| codetriage: dependency-cruiser 12.4s` — and a piped or redirected
run stays silent until the warnings and the summary.

## The human-readable artifacts

One command produces every artifact, into `./.codetriage` by default, and one file is all a person
needs to open:

```sh
npx @funtomd/codetriage slice          # slice what you are standing in
start .codetriage/triage.html          # macOS: open, Linux: xdg-open
```

`--out <dir>` names another directory when you want the artifacts somewhere else. The directory
ignores itself: the first write leaves a `.gitignore` holding `*`, so a new artifacts folder never
shows up in `git status`, and a `.gitignore` that is already there is left alone.

- `metrics.ndjson` — the machine artifact: one line per file, schema `metrics/v1`, the same rows the
  MCP tool serves and the same rows a diff compares.
- `triage.html` — the human page: the picture and the tables behind it in one self-contained file, no
  server, no network, no CDN, so it opens from disk and can be committed or mailed as it is.
- `report.md` — the same tables as compact Markdown, ready to show: the counts, the top five per
  metric, the areas, every cycle with its best cut, and the duplicate hotspots. Under 60 KB on a
  3 090-file slice, so an agent can read the overview without loading the artifact and then drill
  with `report: "files"`, `report: "group"` or `report: "problems"`.

The page opens on the cycles. The tabs across the top hold six views of the same slice — the areas,
the module map (one folder per module, with the problem import red and dashed), all the module files,
the tangle (only the modules in a cycle), every file, and the cycles with their cuts labelled by
effect — and the `report` tab holds the tables: the counts, the analyzer statuses, the ranking
weights, every ranked file, the cycles and the clone pairs.

Hover a block to light its imports (green) and importers (orange) while the rest of the page fades;
click it to open its neighbourhood or, for a module folder, the module whole; `only problematic`
keeps just the links that close a cycle. Drag to pan, wheel to zoom. In the tables, a row's heat says
how far up the ranking it sits: **the top 5 % in red, the next 15 % faintly**, and a file inside an
import cycle carries its `in_cycle` in red. A field nobody measured is `-`, never `0`.

![The cycles: one ring per import cycle, the cuts that would break it labelled](docs/screenshots/triage-cycles.png)

![The module map: one folder per module, a red dashed link closes a cycle](docs/screenshots/triage-module-map.png)

![The report: the ranked files, the top 5 % in red](docs/screenshots/triage-report.png)

## Agent usage (MCP)

The agent sees one tool, `codetriage`, which reports on the repository it is working in. Register the
server once:

```sh
npx @funtomd/codetriage setup                             # asks which agents to write into
npx @funtomd/codetriage setup --agents opencode,codex     # no question
```

Without `setup`, any MCP client takes the entry by hand (Claude Code and Codex shape; opencode uses
`"command": ["npx", "-y", "@funtomd/codetriage", "mcp"]`):

```json
{ "mcp": { "codetriage": { "command": "npx", "args": ["-y", "@funtomd/codetriage", "mcp"] } } }
```

`setup` also installs a `codetriage` skill for each selected agent (it tells the agent when to call the
tool and forbids inventing numbers) and, for opencode, the `/codetriage` and `/codetriage-refresh`
commands. All three are files we manage: setup records the sha256 of each file as it writes it, in
`installed-files.json` in the user cache directory, and a file that still holds that hash is replaced
with the new version and reported as updated — so a new skill or command reaches you on the next
`setup`. A file you edited, or one that was installed before that record existed, is left alone and
reported, and nothing is ever removed. If you installed before that record existed and never edited
these files, run `codetriage setup --adopt-assets` once: it records the files already on disk
without writing them. After that, updates are automatic.

The handshake answers immediately; the analysis runs once, on the first `tools/call`, over the
directory the agent runs in. The server speaks MCP `2025-06-18` (`2026-07-28` if the client asks).

### Commands in the chat

A sentence has to match the skill's description before the tool is called at all, and sometimes that is
slower than typing the command that already knows which report it wants:

| In the chat | What runs |
|---|---|
| `/codetriage` | `summary`, then `files` with `n: 10`, over the directory the agent is in |
| `/codetriage src/api/users.ts` | `file` and `deps` for that file: its record and score, its imports and importers, the cycle it sits in and the cuts that break it |
| `/codetriage src/modules` | `files` and `summary` narrowed to that prefix |
| `/codetriage all` | every row as `metrics.ndjson` writes it — for processing, not for reading in the chat |
| `/codetriage cycles`, `/codetriage duplicates` | the cycle groups with their cuts, the clone pairs |
| `/codetriage-refresh` | `fresh: true` on `summary`, then `codetriage slice` in the working directory — see "The tool surface" below |

Everything typed after the command reaches it as `$ARGUMENTS`, so a bare path and a question
(`/codetriage what should I fix first`) both work, and a bare report name is that report rather than a
path. The commands belong to opencode (`~/.config/opencode/commands/codetriage.md` and
`codetriage-refresh.md`, written by `setup`); Claude Code and Codex get the skill and no command
file, so there you name the tool — "use codetriage" — or just ask the question.

It is not a second tool: the commands call the same MCP server with the same `report` values, so the
answers, the limits and the per-session cache are the ones in "The tool surface" below. For a run
outside the chat — in a terminal, in CI, in a diff — it is still `codetriage slice`.

### What to ask

The skill maps plain requests to tool calls, so no special syntax is needed:

| Request | Call |
|---|---|
| "What should I refactor first in this repo?" | `summary`, then `files` with `n: 10` |
| "Which modules sit in import cycles?" | `cycles` |
| "How do I break the cycle around `src/a.ts`?" | `deps` with that `path` |
| "Show the ten most duplicated files" | `files` with `metric: "dup_lines"` |
| "Which functions are the most complex?" | `files` with `metric: "max_cx_per_fn"` |
| "The files between 300 and 900 duplicated lines" | `files` with `metric: "dup_lines"`, `min: 300`, `max: 900` |
| "Which area is the worst?" | `group` with `by: "area"` |
| "Which files did nobody measure?" | `problems` with `kind: "unmeasured"` |
| "Which files does nothing import?" | `problems` with `kind: "orphan"` |
| "Is `src/services/srs.service.ts` worth splitting?" | `file` with that `path` |
| "Did my change make `src/api/users.ts` more complex?" | `file`, or `slice` plus a diff of `metrics.ndjson` |
| "Give me every record, I will rank them myself" | `all` |

Two rules decide the answer's shape. A `file` report is verdict-shaped: score, rank position, cycle
membership, its import neighbours and a `measured` flag per field; `deps` is the same graph shape without the
record, and carries the whole cycle group when there is one. The analysis covers the directory the agent runs in, and
`path` narrows any report to a prefix. `path` takes a repository-relative prefix, a path from the
repository root, or an absolute path inside it — Windows or POSIX, with `\` or `/`, a leading `./` or
`~`, a trailing `/` — and the root itself, `''` or `.` mean the whole repository; a path outside the root
is refused with the root named in the message.

If an agent ignores the tool, say "use the codetriage tool" once; in opencode `/codetriage` goes
straight there.

### The tool surface

One tool, one required argument `report`, and one optional argument for all of them, `fresh`
(`true` re-runs the analysis before answering):

| `report` | Returns |
|---|---|
| `summary` | Files by language, summed `loc`/`rloc`, cycle and clone counts, unmeasured count per field, every analyzer with status and reason; `path` narrows it to one subtree and `scope` names that subtree (`null` for the whole repository) |
| `files` | Worst files ranked; `n` (default 20, 1–1000), `metric` (`score`, `loc`, `rloc`, `dup_lines`, `complexity`, `logic_complexity`, `max_cx_per_fn`, `long_method`, `in_cycle`), `path` prefix. `min`/`max` (integers) keep only the rows whose `metric` value was measured and inside the range, so a null never reads as a zero, and need a `metric`; `in_cycle` keeps the rows in (or not in) a cycle. Each record carries its ranked value in `score`, plus the weights used, the total, the excluded count and the filters the answer applied |
| `file` | One file by `path`: its `metrics/v1` record, score, rank position, cycle group, `measured` flags, and its `imports`/`importedBy` (sorted, capped at 50, with totals) plus its `scc` summary. An unknown path is refused with up to five closest paths, and the answer carries the slice's own spelling of the path — on a filesystem that ignores case, so does a differently-cased request |
| `deps` | One file by `path` as the graph sees it: `imports`, `importedBy`, totals, the `scc` summary, and when the file is in a cycle the whole group — `id`, `members`, `edges` and the `cuts` that break it |
| `cycles` | Cycle groups (`kind: "module"`) with their stable `id`, members, the `edges` inside each group, the `cuts` that break it (edge, resulting components, largest component) and per-member `externalImporters`; past 30 members a group answers `cuts: null` and a note |
| `duplicates` | Clone pairs with both line ranges; `path` filters |
| `all` | Every file row as `metrics.ndjson` writes it, no score, no ranking (~290 KB for 1.4k files, ~675 KB for 3.1k); `path` filters |
| `group` | Roll the rows up per folder or language: `by` (`area`, `module`, `language`; an area is the first two path segments, a module the first three — `src/modules/<name>` by its full path, never a bare `<name>`, so `src/modules/foo` and `lib/modules/foo` stay apart — the same fold the graph page draws), `metric` (`loc`, `rloc`, `dup_lines`, `complexity`, `logic_complexity`, `files`; default `rloc`) sorts the groups, `n` (1–200) keeps the leaders, `path` narrows. Each group is `{key, files, loc, rloc, dup_lines, complexity, logic_complexity}`, summed over the rows that measured the field — a field nobody measured stays `null` — and `total` counts the groups |
| `problems` | The pointed lists: `kind` (`unmeasured` — rows with at least one unmeasured field, each with its missing names, plus the count per field; `long_method` — rows with `long_method >= 1`; `duplicate_hotspot` — rows ranked by `dup_lines`, each with the number of clone pairs it appears in; `cycle_member` — rows with `in_cycle: true`, each with its group `id` and size; `orphan` — the files nobody imports, each with `importedBy: 0` and `testOnly: false`, plus a second list `testOnly` of the files whose importers all sit in tests), `n` (default 20, 1–200), `path` narrows. `total` is the true count before `n` truncates `files` |

Arguments the chosen report does not read (`metric` on `summary`, `min` on `problems`, `path` on `cycles`)
are refused, not ignored. There is no query language and no arbitrary SQL: every answer is bounded by `n`
and by the rows of the slice.

A server computes its slice once per process and never re-reads it, so after editing files `file`
answers with the old numbers until you pass `fresh: true` on any call: the analysis runs again over
the server's root and the answer — marked `fresh: true` — comes from the new rows, while a cached
answer carries no such key. A rebuild that fails answers the usual analysis error and leaves the
previous slice in place, so the server keeps answering. In opencode `/codetriage-refresh` does
exactly this, and then runs `codetriage slice` when the files on disk are wanted too. The two are
independent: `fresh: true` never writes `.codetriage`, and `slice` never refreshes the server's
cached slice.

## Output: `metrics/v1`

One JSON object per line, eleven keys in alphabetical order:

```
{"complexity":null,"dup_lines":12,"in_cycle":true,"language":"typescript","loc":689,"logic_complexity":null,"long_method":null,"max_cx_per_fn":null,"path":"src/a/b.ts","rloc":581,"v":1}
```

- `null` means "not measured". `0` means "measured, and zero".
- Rows are sorted by `path` in byte order; UTF-8 without BOM; every line ends with `\n`.
- Same repository, same commit produces byte-identical NDJSON and HTML.
- The schema is a contract: a new field is a minor version, a rename is a major one.

## Ranking

Weighted mean of six normalised terms, each capped at 1:

| Weight | Field | Term |
|---|---|---|
| 35 | `rloc` | real lines of code / 400 |
| 25 | `dup_lines` | duplicated lines / `rloc` |
| 25 | `in_cycle` | 1 if the file is in an import cycle, else 0 |
| 8 | `max_cx_per_fn` | worst single-function cyclomatic complexity / 15 |
| 5 | `logic_complexity` | cognitive complexity / 50 |
| 2 | `long_method` | functions over 10 NLOC / 5 |

`score = Σ weight · term / Σ weight`, so weights need not sum to anything. The defaults put 85 of 100 on
size, duplication and cycles, and treat complexity as a refinement. Ties break on `in_cycle`, then
`rloc`, then path. Weights are configurable; the divisors are fixed.

Choose the metric by the job: `score` for where the pain is, `dup_lines` for what to extract,
`max_cx_per_fn` for which function to split, `in_cycle` for what to untangle first.

## What is measured

Four languages: TypeScript (`.ts` `.tsx` `.mts` `.cts`), JavaScript (`.js` `.jsx` `.mjs` `.cjs`), Vue
(`.vue`), Python (`.py`). Skipped: hidden directories and `node_modules`, `vendor`, `build`, `dist`,
`out`, `cache`, `coverage`; `ignore` adds more.

| Analyzer | Provides | Languages |
|---|---|---|
| `own/lines` | `loc`, `rloc` | all four |
| `own/cycles` | `in_cycle` | all four, from the import graph |
| `own/python-imports` | the Python import graph | Python |
| `dependency-cruiser` | the import graph | TypeScript, JavaScript, Vue |
| `jscpd` | `dup_lines`, clone pairs | all four, with the clone thresholds from the config (`minTokens`, `minLines`) |

`dependency-cruiser`, `jscpd`, `typescript` and `@vue/compiler-sfc` are dependencies of this package, so
one install brings them. Python 3 with `lizard` is optional and provides the four complexity fields:

- `complexity` is cyclomatic complexity summed over the file's functions;
- `logic_complexity` is cognitive complexity summed the same way;
- `max_cx_per_fn` is the highest cyclomatic complexity of one function;
- `long_method` counts functions over 10 NLOC.

Without lizard those four fields stay `null` and a warning names the reason. On the first `slice` or
`mcp` run, the tool offers to install Python and lizard, printing the exact command; `codetriage setup`
re-runs the offer, `CODETRIAGE_SKIP_SETUP=1` skips it, `CODETRIAGE_YES=1` accepts it, and in CI nothing
is installed. Top-level `migrations` and `migration` directories are excluded from the four complexity
fields, because one-off migrations would otherwise dominate the ranking.

Upstream homes: [dependency-cruiser](https://github.com/sverweij/dependency-cruiser),
[jscpd](https://github.com/kucherenko/jscpd), [lizard](https://github.com/terryyin/lizard),
[Python 3](https://www.python.org/).

One failure mode is deliberate: a language whose files exist but whose import graph is missing leaves
`in_cycle: null` and makes `slice` exit `1`, so a broken graph cannot look like a clean repository.
`--allow-degraded` accepts it with exit `0`. Every other missing analyzer degrades to `null` fields with
exit `0`.

## CLI

```sh
codetriage slice [path] [--out <dir>] [--config <file>] [--allow-degraded]
codetriage mcp   [path] [--config <file>]
codetriage doctor
codetriage setup [--agents <id1,id2>] [--adopt-assets]
codetriage --help
codetriage --version
```

`path` defaults to `.`, `--out` to `./.codetriage` (created if missing, beside where the command was
run), `--config` to `<path>/codetriage.config.json` (optional).
`doctor` is read-only and always exits `0`. `setup` re-runs the installer: Python and lizard, then agent
registration. `--adopt-assets` records the skill and command files already on disk, for an install made
before the record existed, and writes no file.

## Configuration

An optional `codetriage.config.json` at the target root:

```json
{
  "ignore": ["generated/**"],
  "analyzers": { "jscpd": { "minTokens": 30, "minLines": 4 }, "own/mine": { "module": "./tools/mine.js" } },
  "ranking": { "weights": { "rloc": 40, "dup_lines": 30, "in_cycle": 30 } },
  "owner": { "in_cycle": "own/cycles" }
}
```

Every key is optional. An unknown key, an unknown analyzer id or field, or a module that cannot be
imported is `E_CONFIG` (exit 2). `owner` resolves a deliberate overlap between two analyzers; without it,
two analyzers claiming one field for one language is `E_REGISTRY_CONFLICT` (exit 2). `include` is
validated but does not filter yet; use `ignore`.

`analyzers.jscpd.minTokens` and `analyzers.jscpd.minLines` set jscpd's own clone thresholds, passed to it
as `--min-tokens` / `--min-lines`: a clone shorter than either is never reported, so it is absent from the
slice rather than counted as zero duplicated lines. Both must be positive integers — a zero, a fraction or
a string is `E_CONFIG` — and an absent key passes no flag, leaving jscpd's default (50 tokens, 5 lines) in
place. They are the first analyzer options: any entry may carry a positive-integer option, which its
analyzer reads from `context.options.analyzers[<id>]`; an unknown key is still `E_CONFIG`.

## Limits

- Not an analyzer, linter or rule engine: it runs existing analyzers and ranks their output.
- Not a code reviewer: it reports numbers about a file, not a verdict on a diff.
- Not a service: no daemon, no dashboard, no telemetry, no network access at runtime. The HTML is a
  by-product for humans; the MCP tool is the main interface.
- Not a fixer: it never edits code.
- One slice per server session; see the freshness note above.

## Status

Published on npm, MIT. Pilot gate passed on three stacks: a NestJS/TypeScript service (3 090 files,
9 strongly connected components over 45 files, ~15 s), a Nuxt/Vue app (1 411 files, 4 components, 7 s),
and a Python plus TypeScript repository without `tsconfig` (80 files, warning about unresolved aliases,
still slices). With `dependency-cruiser` and `jscpd` removed, the run writes `null` fields and exits `1`
unless `--allow-degraded` is passed. CI runs the suite on Windows with Node 22 and 24; Linux coverage of
the adapter fakes is still missing.

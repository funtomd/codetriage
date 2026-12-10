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

**Which files should I fix first — and how complex is the file I just wrote?**

A coding agent can produce a thousand lines before lunch, and nothing in its loop answers either
question: what to refactor next, and whether the change it just made left the code heavier. `codetriage`
answers both from one command, and serves the same answer as an **MCP tool** the agent calls itself.
The primary interface is that tool call; the file report and the HTML page are for the human in the
same loop. No daemon, no dashboard, no telemetry.

## The problem

An agent's loop is *pick a target → read it → change it → check it*. Reading is solved, editing is
solved. Picking the target and checking the result are guesses, because each existing tool measures one
dimension and stops there:

| tool | answers | leaves out |
|---|---|---|
| `dependency-cruiser` | what depends on what, where the cycles are | nothing about size or duplication |
| `jscpd` | where the duplicated code is | nothing about structure |
| `knip` | what is unused | nothing about complexity |
| `sonar` / CodeCharta | complexity, smells | needs a server, or an 18 MB JSON no agent can read |

So "make this repo healthier" becomes: run four tools, read four output formats, join them by hand —
and the numbers are not comparable between repositories anyway. An agent with a 200k-token context
cannot afford that detour, so it opens whatever file looks relevant, rewrites it, and moves on. Debt
grows where the agent happened to be looking, and nobody can tell whether the file got better or worse.

`codetriage` *is* that join, plus a ranking, delivered as one tool call. It measures, ranks and reports;
it never edits your code.

## The two questions, as tool calls

**What should I refactor first?** Ask for the project, then the worst files, then one file:

```json
{"report": "summary"}                            // size, what was measured, what is missing
{"report": "files", "n": 10}                     // the 10 worst files right now, by composite score
{"report": "files", "n": 10, "metric": "dup_lines"}        // or by the axis you care about:
{"report": "files", "n": 10, "metric": "max_cx_per_fn"}    // worst single function
{"report": "files", "n": 10, "metric": "long_method"}      // most functions over 10 NLOC
{"report": "file", "path": "src/services/srs.service.ts"}   // is this one worth it, and why
```

`report: "file"` is the one an agent should call before touching anything: it returns the record, the
score, the rank position, cycle membership, and a `measured` flag per field — so a `null` is read as
"not measured", never as "zero complexity".

**Did what I just wrote get worse?** The ranking is deterministic, so the answer is a diff. Commit
`metrics.ndjson` once, then after a change:

```sh
npx @funtomd/codetriage slice && git diff -- metrics.ndjson
```

A refactor should shrink `rloc`/`dup_lines` and lower `max_cx_per_fn` and `long_method`; a line that
grows is the change admitting it moved the work, not removed it. For the same check from the agent side,
call `report: "file"` on the edited paths — and note that one MCP server computes its slice once per
session, so after an edit it reports stale numbers: use `codetriage slice` for before/after, or restart
the server.

## Use it from your agent (MCP)

The pointer an agent needs is one server entry, which runs `npx -y @funtomd/codetriage mcp` over stdio.
`codetriage setup` writes it for you into every coding agent it finds (opencode, Claude Code, Codex),
with a checkbox each when you are at a terminal:

```sh
npx @funtomd/codetriage setup                  # ask, then register in the agents you keep
npx @funtomd/codetriage setup --agents opencode,codex   # skip the question
```

Any other MCP client takes the same command by hand (the shape below is what Claude Code and Codex
write; opencode uses `"command": ["npx", "-y", "@funtomd/codetriage", "mcp"]`):

```json
{ "mcp": { "codetriage": { "command": "npx", "args": ["-y", "@funtomd/codetriage", "mcp"] } } }
```

Beside the server entry, each selected agent gets a `codetriage` skill — it tells the agent when to use
the tool and how (`report: "file"` for a named path, `summary` then `files` with `n: 10` otherwise, and
never a number the tool did not return) — and opencode also gets the `/codetriage` slash command. Files
a person wrote are never overwritten; an entry that differs is reported and left alone.

### Talking to the agent

Once the server is registered there is nothing to start: open the agent in the repository and ask in
your own words. The skill carries the trigger phrases, so no special syntax is needed.

| you want | say something like | the agent calls |
|---|---|---|
| where to start | "What should I refactor first in this repo?" | `summary`, then `files` with `n: 10` |
| the most tangled places | "Which modules sit in import cycles?" | `cycles` |
| what to extract | "Show the ten most duplicated files" | `files` with `metric: "dup_lines"` |
| which function to split | "Which functions are the most complex?" | `files` with `metric: "max_cx_per_fn"` |
| one file before touching it | "Is `src/services/srs.service.ts` worth splitting?" | `file` with that `path` |
| check after an edit | "Did my change make `src/api/users.ts` more complex?" | `file`, or `codetriage slice` and a diff of `metrics.ndjson` |
| the whole set, ranked yourself | "Give me every file record and I will rank it" | `all` |

Two things worth knowing:

- ask for a *file* and you get a verdict-shaped answer — score, rank position, cycle membership and
  `measured` flags; ask for the *project* and you get the list to choose from;
- the analysis always covers the directory the agent runs in. An agent opened on `packages/api` sees
  that subtree only, and `path` narrows any report further.

Numbers are never invented: the skill forbids guessing a score or a rank, and a field the analyzers did
not measure comes back `null` with the reason listed in `summary` — `null` is "unknown", not zero.

If an agent ignores the tool, say it once plainly: *"use the codetriage tool"*. In opencode the slash
command does the same — `/codetriage what should I fix first` — and any client can call the tool by
name with `report` set.

The server speaks JSON-RPC 2.0 over stdio, one frame per line, MCP protocol `2025-06-18` (or
`2026-07-28` if the client asks). The handshake answers immediately; the analysis runs once, on the
first `tools/call`, against the directory the agent is working in. It is read-only and makes no network
request of its own.

There is exactly one tool, `codetriage`, with a required `report` argument:

| `report` | returns |
|---|---|
| `summary` | the project — or, with `path`, one subtree of it — in one screen: files by language, summed `loc`/`rloc`, cycle and clone counts, how many files are unmeasured per field, every analyzer with its status and reason, and the `scope` the numbers were counted over (`null` for the whole repository) |
| `files` | the worst files ranked, `n` at a time (`n` = 20 by default, 1–1000); `metric` picks the ranking field (`score` by default, or `loc`, `rloc`, `dup_lines`, `complexity`, `logic_complexity`, `max_cx_per_fn`, `long_method`, `in_cycle`); `path` narrows to a prefix. Each record carries the ranked value in `score`, plus the weights used, the total and the excluded count |
| `file` | one file by `path`: its `metrics/v1` record, its score, its rank position, its cycle group, and a `measured` flag per nullable field. An unknown path is refused with up to five closest paths to try |
| `cycles` | the cycle groups (`kind: "module"`) with their member chains |
| `duplicates` | clone pairs, with both line ranges; `path` filters to pairs touching that prefix |
| `all` | every file row exactly as `metrics.ndjson` writes it — no score, no ranking, for an agent that ranks or processes the set itself (≈290 KB for ~1.4k files, ≈675 KB for ~3.1k); `path` narrows to a prefix |

An argument the chosen report does not read (say `metric` on `report: "summary"`) is refused rather
than ignored, so an agent learns the surface instead of silently losing the parameter it meant to use.

`path` is read the same way by every report that takes it: `app`, `./app/`, `app\sub`,
`E:/repo/app` and `/home/me/repo/app` all mean the same subtree, the root itself, `''` and `.` mean the
whole repository, and a path outside the root is refused with the root named in the message.

## What you get

`codetriage slice` writes exactly two files — and the same slice is also served as the MCP tool above:

1. **`metrics.ndjson`** — the data. One line per file, one versioned schema (`metrics/v1`), the same
   eleven keys in the same order for every file:

   ```
   {"complexity":null,"dup_lines":12,"in_cycle":true,"language":"typescript","loc":689,"logic_complexity":null,"long_method":null,"max_cx_per_fn":null,"path":"src/a/b.ts","rloc":581,"v":1}
   ```

2. **`triage.html`** — the same data for a human: counts, a ranking table, the cycle groups, the clone
   pairs, and the status of every analyzer (with the reason for any that did not run). One
   self-contained file: inline styles, no script, no network, no timestamp, no machine path.

## Quick start

Requires Node `^22.12`, `^24` or `>=26`.

```sh
npx @funtomd/codetriage slice          # analyse the current directory
```

Then open `triage.html` next to it. `slice` writes nothing to stdout (it pipes), so its warnings and a
one-line summary go to stderr:

```
$ codetriage slice
1411 files, 4 cycles, 925 clone pairs written to . in 6988 ms
```

`codetriage doctor` prints a read-only truth table — which analyzers are present, which are missing,
and how to fix the missing one.

## How the score works

The composite score is a weighted mean of six normalised terms, each in `[0, 1]`:

| weight | field | term |
|---|---|---|
| 35 | `rloc` | real lines of code / 400 |
| 25 | `dup_lines` | duplicated lines / `rloc` |
| 25 | `in_cycle` | `1` if the file is in an import cycle, else `0` |
| 8 | `max_cx_per_fn` | worst single-function cyclomatic complexity / 15 |
| 5 | `logic_complexity` | cognitive complexity / 50 |
| 2 | `long_method` | functions longer than 10 NLOC / 5 |

Every numeric term is capped at 1, so a single outlier cannot dominate. `score = Σ weight·term / Σ
weight`, so a weight table need not sum to anything. The defaults put 85 of 100 on size, duplication and
cycles — the three things that make a file expensive to change — and use complexity as a refinement.
Ties break on `in_cycle`, then `rloc`, then path, so the order is total and stable. Weights are
overridable in the configuration; the divisors are not.

Pick the metric to match the job: `score` for "where is the pain", `dup_lines` for "what to extract",
`max_cx_per_fn` for "which function to split", `in_cycle` for "what to untangle first".

## The record: `metrics/v1`

One line per file, eleven keys in alphabetical order: `complexity`, `dup_lines`, `in_cycle`,
`language`, `loc`, `logic_complexity`, `long_method`, `max_cx_per_fn`, `path`, `rloc`, `v`.

- **`null` means "not measured", never zero.** `0` always means "measured, and genuinely zero".
- Rows are sorted by `path` in byte order; UTF-8, no byte-order mark; every line ends with one `\n`.
- Same repository, same commit → byte-identical NDJSON and HTML, which is what makes the before/after
  diff above meaningful.
- The schema is a contract: adding a field is a minor version, renaming one is a major version.

## What gets measured

Four languages: TypeScript (`.ts` `.tsx` `.mts` `.cts`), JavaScript (`.js` `.jsx` `.mjs` `.cjs`), Vue
(`.vue`) and Python (`.py`). Hidden directories and `node_modules`, `vendor`, `build`, `dist`, `out`,
`cache`, `coverage` are never walked; `ignore` adds more.

Nothing needs installing beyond the package itself — the analyzers are regular dependencies:

| analyzer | provides | languages |
|---|---|---|
| `own/lines` | `loc`, `rloc` | all four |
| `own/cycles` | `in_cycle` | all four (consumes the import graph) |
| `own/python-imports` | the Python import graph | Python |
| `dependency-cruiser` | the import graph | TypeScript, JavaScript, Vue |
| `jscpd` | `dup_lines` and the clone pairs | all four |

The four complexity fields come from **lizard**, which is optional: it needs a Python 3 interpreter
with the `lizard` module, and without one the four fields stay `null` with a warning. On first use
`codetriage` offers to install both, with the exact command it will run; `codetriage setup` re-asks
after a decline or an `--ignore-scripts` install. A missing analyzer is never a failed run — its
fields are `null` and the reason is recorded.

The four fields, per file, and what a refactor does to them:

- `complexity` — cyclomatic complexity, summed over the file's functions. Falls when branches leave.
- `logic_complexity` — cognitive complexity (the scale Sonar thresholds are written on), summed. Falls
  when nesting flattens.
- `max_cx_per_fn` — the highest cyclomatic complexity of any single function: the number a "split this
  function" refactor is measured by.
- `long_method` — how many functions exceed 10 NLOC (strictly greater): the number an "extract this"
  refactor is measured by.

Top-level `migrations/` and `migration/` directories are excluded from the complexity fields (one-off
migrations are expected to be cyclomatic and would otherwise dominate the ranking); their size,
duplication and cycles are still measured.

Where the parts come from: [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) (graph),
[jscpd](https://github.com/kucherenko/jscpd) (clones), [lizard](https://github.com/terryyin/lizard)
(complexity) and [Python 3](https://www.python.org/) (runs lizard and the Python import scan).

The one strict case: a language that has files but no import graph leaves `in_cycle: null` and makes
`slice` exit `1`, because a silent missing graph would look like a clean repository. Pass
`--allow-degraded` to accept it and exit `0`.

## CLI

The package is `@funtomd/codetriage`; the command it installs is `codetriage`.

```sh
codetriage slice [path] [--out <dir>] [--config <file>] [--allow-degraded]
codetriage mcp   [path] [--config <file>]
codetriage doctor
codetriage setup [--agents <id1,id2>]
codetriage --help | --version
```

`path` defaults to `.`; `--out` defaults to `path`; the configuration file defaults to
`<path>/codetriage.config.json` and is optional.

Exit codes: `0` success, `1` degraded import graph (`slice` only, without `--allow-degraded`), `2` a
refusal — `E_USAGE`, `E_NO_INPUT`, `E_CONFIG`, `E_REGISTRY_CONFLICT` or `E_WRITE`, printed to stderr as
`CODE: message`. A refusal writes no artifact.

## Configuration

An optional `codetriage.config.json` at the target root:

```json
{
  "ignore": ["generated/**"],
  "analyzers": { "jscpd": { "enabled": false }, "own/mine": { "module": "./tools/mine.js" } },
  "ranking": { "weights": { "rloc": 40, "dup_lines": 30, "in_cycle": 30 } },
  "owner": { "in_cycle": "own/cycles" }
}
```

Every key is optional. An unknown key, an unknown analyzer id or field, or a module that cannot be
imported is `E_CONFIG` (exit 2). `owner` resolves a deliberate overlap between two analyzers; without
it, two enabled analyzers claiming one field for one language is `E_REGISTRY_CONFLICT` (exit 2).
`include` is accepted and validated but does not filter yet — use `ignore`. A repository that wants
tight thresholds for agent-written code can raise the complexity weights; the divisors are fixed.

## Non-goals

- not an analyzer, not a linter, not a rule engine — it drives the analyzers that already exist;
- not a code reviewer: it reports numbers about a file, it does not judge a diff or a design;
- not a hosted service: no telemetry, no network access, no daemon;
- not a dashboard product: the HTML is a by-product for humans, the MCP tool is the real interface;
- not a fixer: it ranks files, it never edits them.

## Status

Pre-1.0 (`0.1.3`, published). The pilot gate passed on three stacks: a NestJS/TypeScript service
(3 090 files, 9 strongly-connected components over 45 files, ~15 s), a Nuxt/Vue app (1 411 files, 4
components, 7 s) and a Python + TypeScript repository with no `tsconfig` (80 files, warning about
unresolved aliases, still slices). With `dependency-cruiser` and `jscpd` removed, the run writes `null`
fields, never clean-looking zeros, and exits `1` unless `--allow-degraded` is passed. Two runs on the
same commit are byte-identical.

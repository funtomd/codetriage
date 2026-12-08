# codetriage

Agent-first code health: one command turns a repository into **a ranked list of files worth fixing
first**, and the same data into **an MCP tool an agent can call** — no server, no dashboard required.

> Status: pre-alpha. The contract below is the draft; nothing is published yet.

## Why

Existing tools each answer one question:

| tool | answers | leaves out |
|---|---|---|
| `dependency-cruiser` | what depends on what, where the cycles are | nothing about size or duplication |
| `jscpd` | where the duplicated code is | nothing about structure |
| `knip` | what is unused | nothing about complexity |
| `sonar` / CodeCharta | complexity, smells | needs a server, or a 18 MB JSON no agent can read |

An agent asked to "make this repo healthier" has to run four tools, read four formats and join them
itself — and the answers are not comparable across repositories. `codetriage` is the join and the
ranking, nothing else.

## What it produces

1. **`metrics.ndjson`** — one line per file, one schema, versioned `metrics/v1`:

   ```
   {"v":1,"path":"src/a/b.ts","loc":689,"rloc":581,"complexity":485,"logic_complexity":353,
    "max_cx_per_fn":43,"long_method":9,"in_cycle":true,"dup_lines":12}
   ```

   `null` means "this source was not run", never "zero".

2. **`triage.html`** — the same data for a human: a ranked table and the cycle graph. Optional,
   generated locally, no network.

3. **MCP tools** (the primary interface):

   | tool | returns |
   |---|---|
   | `worst_files(metric, n, path?)` | top-n files by a composite or a single metric, with the fields above |
   | `cycles()` | cycle groups (module/entity/other) with the chain |
   | `duplicates(path?)` | clone pairs touching a path, with line ranges |

## Design rules

- **Never re-analyse.** The analyzers are external commands and stay external (peer deps):
  `dependency-cruiser` for the graph, `jscpd` for duplicates, optionally `knip` for dead code and
  `ccsh` for cognitive complexity.
- **Graceful absence.** Without `ccsh` the complexity fields are `null` and the tool still works.
  No Java, no Docker, no database.
- **One schema, one version.** `metrics/v1` is a contract; adding a field is a minor version,
  renaming is a major one.
- **Deterministic.** Same repo, same commit → byte-identical NDJSON, so a snapshot can be committed
  and diffed.

## Non-goals

- not an analyzer, not a linter, not a rule engine;
- not a hosted service, no telemetry, no network access;
- not a dashboard product: the HTML is a by-product for humans;
- not a fixer: it ranks, it never edits code.

## Install (planned)

```sh
npx codetriage slice .          # writes metrics.ndjson + triage.html
npx codetriage mcp              # starts the MCP server over stdio
```

## Pilot gate before 0.1

Not published until it produces a meaningful top-20 on three repositories with different stacks
(NestJS/TS, Vue/TS, Python) and degrades correctly when `ccsh` and `knip` are missing.

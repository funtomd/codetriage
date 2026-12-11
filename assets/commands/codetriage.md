---
description: Rank the files worth fixing first with the codetriage MCP tool
---

Use the codetriage MCP tool on the repository in the working directory.

When `$ARGUMENTS` names one file (a path naming a single file in the slice, e.g. `src/api/users.ts`),
call `report: "file"` with that `path`, and `report: "deps"` with the same `path` when the question
is how to untangle it or who imports this file / what it imports — `deps` needs `path` too. Both
answer both directions: `imports` and `importedBy` stop at 50 paths with the true totals beside them
in `importsTotal` and `importedByTotal`, so quote the total and never present a truncated list as
every importer or every import.

When `$ARGUMENTS` names a directory or a prefix (e.g. `src`, `src/modules`), call `report: "files"`
with `path` set to that prefix, and `report: "summary"` with the same `path`. Never `report: "file"`
or `report: "deps"` for these: both refuse anything that is not exactly one file.

With no path, call `report: "summary"`, then `report: "files"` with `n: 10`, and call
`report: "cycles"` on your own whenever the question is about the dependency graph, a tangle or
what imports what.

When the question is what is duplicated, call `report: "duplicates"`, with `path` set to that
prefix when the question names an area (`duplicates` keeps a pair when either file of it is under
the prefix). It returns every clone pair with both paths and their line ranges, plus lines and
tokens, never only
a count: quote the pairs — file, line range, lines and tokens — not just how many there are.

When `$ARGUMENTS` is the name of a report rather than a path — `all`, `cycles`, `duplicates`,
`summary`, `files` — call exactly that report over the whole repository, with no `path`, except
`duplicates`: naming it still means the duplicates report, but call it with `path` set to the area
the person named, and when the whole repository is genuinely wanted, say the answer is about 400 KB
and quote the pairs selectively instead of dumping them. `all` is
every row `metrics.ndjson` writes and reaches ~675 KB on a three-thousand-file repository: never paste
the rows into the chat, report how many came back and point at `codetriage slice`, which writes the
same rows to `metrics.ndjson` for the person to process.

Cuts come only from `report: "cycles"` and `report: "deps"`, and those two also carry the full edge
list of a cycle. `report: "file"` carries the file's `imports`/`importedBy` — capped, with the true
totals — and its cycle as `{kind, members}`: no cuts. `report: "all"` is every row as
`metrics.ndjson` writes it: no edges, no score.

Present the numbers the tool returned — paths, scores, ranks, clone pairs — exactly as given.
Never invent a number and never round one to make a point. A field is `null` when its analyzer is
absent: say so instead of reading `null` as zero.

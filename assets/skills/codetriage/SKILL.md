---
name: codetriage
description: Rank the files of a repository worth fixing first, through the codetriage MCP tool. Use when asked what to fix first, where the tech debt is, which files are duplicated, most complex or tangled in cycles, or for a code-health report over a repository or one file.
---

# codetriage

The `codetriage` MCP server is registered for this agent. It serves one read-only tool,
`codetriage`, over a report of the repository in the agent's working directory.

Call the tool; never guess at numbers.

1. If the request names a file, call the tool with `report: "file"` and `path` set to that
   repository-relative path. When the question is how to untangle a cycle, or who imports this
   file or what it imports, call `report: "deps"` with the same path: it returns the whole group,
   its edges and the cuts ranked by effect. Both reports answer both directions, but `imports` and
   `importedBy` stop at 50 paths — the true totals are `importsTotal` and `importedByTotal`, so a
   short list is truncated, not complete.
2. Otherwise call `report: "summary"` first, then `report: "files"` with `n: 10`.
3. `report: "cycles"` answers with each group's members, edges, cuts and external importer
   counts, and `report: "duplicates"` answers every clone pair with both paths and their line
   ranges, never only a count; `path` narrows `duplicates` to a subtree and `report: "files"`
   to a prefix.
4. Present what the tool returned — paths, scores, ranks and clone pairs — exactly as given.
   Never invent a number, a rank or a file name, and never round a score to make a story.
5. A field is `null` when its analyzer is absent: say so, and do not read `null` as zero.

## Staleness

The slice is built on the first call and cached for the server process, so editing files leaves
the tool answering the old numbers. `fresh: true` on any call re-runs the analysis and marks the
answer `fresh: true`. `codetriage slice` writes the same rows to `./.codetriage` as
`metrics.ndjson`, `triage.html` and `report.md`. The two are independent: neither refreshes the
other.

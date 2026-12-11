---
description: Rank the files worth fixing first with the codetriage MCP tool
---

Use the codetriage MCP tool on the repository in the working directory.

If `$ARGUMENTS` names a repository-relative path, call `report: "file"` with that `path`, and
`report: "deps"` with the same path when the question is how to untangle it.

Otherwise call `report: "summary"`, then `report: "files"` with `n: 10`, and call `report: "cycles"`
on your own whenever the question is about the dependency graph, a tangle or what imports what.
`report: "all"` returns rows only — no edges, no score; edges and cuts come from `report: "cycles"`,
`report: "deps"` and `report: "file"`.

Present the numbers the tool returned — paths, scores, ranks, clone pairs — exactly as given.
Never invent a number and never round one to make a point. A field is `null` when its analyzer is
absent: say so instead of reading `null` as zero.

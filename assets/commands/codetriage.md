---
description: Rank the files worth fixing first with the codetriage MCP tool
---

Use the codetriage MCP tool on the repository in the working directory.

If `$ARGUMENTS` names a file, call it with `report: "file"` and `path` set to that
repository-relative path. Otherwise call `report: "summary"`, then `report: "files"` with `n: 10`.

Present the numbers the tool returned — paths, scores, ranks, clone pairs — exactly as given.
Never invent a number and never round one to make a point. A field is `null` when its analyzer is
absent: say so instead of reading `null` as zero.

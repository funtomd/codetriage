---
description: Refresh codetriage answers in the chat, and the .codetriage artifacts on disk
---

Use this when the answers may be stale — files changed since the server built its slice — or when
the person wants the files on disk rebuilt. The two are independent, and neither refreshes the
other.

For fresh numbers in the conversation, call the `codetriage` MCP tool with `fresh: true` and any
`report` (`summary` is the cheapest). The server re-runs the analysis over its root and the answer
comes back marked `fresh: true`. A cached answer carries no such key.

For the artifacts on disk, run `npx -y @funtomd/codetriage slice` in the working directory, or on
the path `$ARGUMENTS` names when there is one. It rewrites `.codetriage/` — `metrics.ndjson`,
`triage.html` (the one page: the tables and the picture) and `report.md`, plus the directory's own
`.gitignore` — and prints the directory and one summary line on stderr.

When both are wanted, do them in that order: fresh answers first, then the files.

Report what changed — files, cycles, clone pairs and how long the run took, exactly as the summary
line gives them. Never invent a number, and never read a `null` field as zero.

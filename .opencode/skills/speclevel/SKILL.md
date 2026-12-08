---
name: speclevel
description: Author, execute and review a speclevel specification - the artifact set, the task markers including [M], the wave graph, the verification section and the command forms.
---

# speclevel

Use this skill whenever the project keeps its specifications under `specs/` and drives work from them.
`speclevel` is one binary with no runtime dependencies: it validates a specification against its own
contracts and drives task execution from the command line. It never calls a model; the semantic review
is a separate session driven by the reviewing instruction.

## The artifact set

A specification is a directory `specs/<name>/` holding six artifact kinds:

| File | Holds |
| --- | --- |
| `intent.md` | Frontmatter with the lifecycle state, what the product is and why, the wish, `## Scope`, `## Non-Goals`, then numbered `### Requirement <N>:` blocks, each with `#### Acceptance Criteria` and a `(check: <reference>)` on every criterion |
| `architecture.md` | Components, data model, error model, CLI surface, data impact and testing strategy |
| `contracts/<domain>.md` | One public interface per file, with `## Interface`, `## Inputs`, `## Outputs` and an error table under `## Errors` |
| `tasks.md` | Numbered tasks with file lists and metadata, plus the wave graph |
| `grill.md` | Every question asked before the specification, the owner's answer and what it changed |
| `review.md` | One section per review round: number, date, agent, model, blockers as `file:line`, verdict |

Specification artifacts live in `specs/` and nowhere else. `specs/_template/` holds the template set;
it is copied by `speclevel new` and never validated. `evidence/<task>.json` records what a task
actually did — owner, claim commit, done time and touched files — and is written only by `claim`,
`done` and `release`.

## Task markers

A task line starts in column 0 and matches `- [ ] N. Imperative title`. The marker column holds only
`[ ]`, `[~]` and `[x]`; any other character between the brackets is a malformed checkbox. The marker
is the task state:

| Marker | State |
| --- | --- |
| `[ ]` | unchecked and available |
| `[~]` | claimed; the line ends with `<!-- owner: <id> -->` |
| `[x]` | done |

A manual task is written `- [ ] 7. [M] Title`: `[M]` starts the title, never the checkbox. Its
marker stays `[ ]`, and it marks an external account, a human signature or a production switch — no
agent may claim, complete or release it, and every task blocked by it waits.

`claim`, `done` and `release` are the only writers of the marker line. A task block also carries
`Files:`, `Outputs:`, `Inputs:`, `_Type:` (`backend`, `ui` or `docs`), `_Tests:` (`yes`, `no` or `mvp`)
and `_Requirements:` — a comma-separated list shaped `N.M`.

## The wave graph

`tasks.md` ends with a `## Task Dependency Graph` section holding one JSON object:

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3"], "dependsOn": [0] }
  ],
  "after": { "3": ["2"] }
}
```

A task belongs to exactly one wave, a wave starts only after the waves listed in its `dependsOn`
(and after every earlier wave when `dependsOn` is absent), and an `after` edge adds order inside a
wave. `speclevel plan <spec>` prints the waves, every task's `blockedBy` set and the next task that is
open and unblocked; take the task from the plan instead of choosing one yourself.

## Verification

`tasks.md` carries a `## Verification` section holding the fenced commands that prove the work. Run
them before closing a task and quote the failing lines when one fails. `speclevel context <spec>
<task>` prints the execution bundle for one task: the intent requirements it names, the architecture
sections that mention its files, the contracts it names by path, the task block and the verification
commands. It is assembled from the specification alone.

## Command forms

| Command | Purpose |
| --- | --- |
| `speclevel --version` | Print the package semver |
| `speclevel --help` | List the commands and the global flags |
| `speclevel init` | Write the workspace, the templates and the agent integration |
| `speclevel new <name>` | Create `specs/<name>/` from the templates |
| `speclevel check [<path>]` | Validate one specification or all of them |
| `speclevel status <name> <state>` | Move a specification to a forward state |
| `speclevel start <name> --branch <branch>` | Move a specification to `in-progress` and record its branch |
| `speclevel ship <name> --commit <sha>` | Move a specification to `shipped` and record its commit |
| `speclevel context <spec> <task>` | Print the execution bundle for one task |
| `speclevel plan <spec>` | Print the waves, each task's blocked-by set, and the next task |
| `speclevel baseline <name>` | Scaffold a specification from the code that already exists |
| `speclevel claim <spec> <task>` | Claim a task and commit the marker line plus its evidence file |
| `speclevel done <spec> <task>` | Mark a claimed task done and commit the marker line plus its evidence file |
| `speclevel release <spec> <task>` | Return a claimed task to unchecked and commit the marker line plus its evidence file |

Every command accepts `--dir <path>` for the project root and `--json` for newline-delimited JSON:
stage events first, one payload object last. `check` exits 0 when no finding reaches `--fail-on`
(`critical` by default), 1 when one does, and 2 on an execution error.

A typical loop:

```
speclevel init
speclevel new store-admin
speclevel check specs/store-admin
speclevel plan store-admin
speclevel claim store-admin 3
speclevel context store-admin 3
speclevel done store-admin 3
```

A manual `[M]` task is never claimed: wait for the human step, or report the task as blocked.

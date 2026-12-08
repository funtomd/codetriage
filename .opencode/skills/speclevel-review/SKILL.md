---
name: speclevel-review
description: Review a speclevel specification read-only, append one round to review.md and return the verdict in one line.
---

# Review a specification

This skill turns `specs/<name>/` into a verdict. The CLI stays deterministic; this skill is the
semantic layer and the only part that reads with a model. It takes one argument — the spec name —
and runs five steps in the order written here.

**A review that edits what it reviews is not a review.** The skill may not edit any artifact:
`intent.md`, `architecture.md`, `tasks.md`, `grill.md`, every file under `contracts/`, and every
earlier round of `review.md`. The only writes are one appended round in `specs/<name>/review.md` and
the three frontmatter fields `verdict`, `reviewed` and `blockers` in `intent.md`. A request to change
a specification file is refused with `EDIT_REFUSED`, and the refusal never replaces the verdict line.

**Nothing runs silently.** Every step prints a line with its start time before it blocks, and a line
with its outcome and elapsed time when it returns. A run that shows no line for more than a minute is
a defect of the skill, not of the tool.

## Inputs

| Input | Type | Meaning |
| --- | --- | --- |
| spec name | string | Directory under `specs/` |
| spec directory | path | `specs/<name>/`, read-only |
| `check` output | JSON lines | The mechanical layer's report, read first |
| previous rounds | `review.md` | Context for what was already raised and answered |

A previous round is context, not a proof: a finding it raised may be fixed, and a finding it missed
stays open until this run cites it.

## Step 1 — The mechanical check, first

Before you read anything else, run:

```
speclevel check --json <spec>
```

Read the report's own counters and print one line:

```
check: <n> tasks, <c> critical
```

`<n>` is the number of tasks the checker counted and `<c>` is the number of critical findings. The
critical count decides nothing here — it only frames the review. Never recount tasks by hand and
never trust a number the specification states about itself.

## Step 2 — Fan out, one read-only pass per artifact

Start one pass for each artifact — `intent.md`, `architecture.md`, `tasks.md`, `grill.md` and every
file in `contracts/` — and run them **concurrently**. All passes start in one batch; no pass waits
for another, because the artifacts do not depend on each other's reading.

Each pass sees only its own file plus the contract files that file references, and it judges only
that scope: whether this file says what its own contract requires, not whether the specification as
a whole is consistent.

Each pass prints a line when it starts and a line when it ends:

```
pass contracts/cli.md start 20:31:07
pass contracts/cli.md ok 3 findings 41s
```

A pass that cannot read its artifact prints `pass <file> fail <reason>`, and the run ends with
`BLOCKED`: a specification that cannot be read cannot be judged.

## Step 3 — Merge: the links between artifacts

When every pass has returned, run one more pass over the links between artifacts — a requirement no
task cites, a contract no architecture section names, a grill answer the intent contradicts. Only
this pass judges the links: a per-artifact pass that found nothing has not proved the specification
consistent, and a merge pass that skips a link has left the specification unjudged.

## Step 4 — Write the round

Append a new round to `specs/<name>/review.md`. Never rewrite an earlier round: a round is an
immutable record of what this run found.

The heading is one line, and the verdict line follows it:

```markdown
## Round <n> — <date> — <agent> on <model>

**Verdict: <V>** · <b> blockers · <nb> non-blockers · <min> min
```

`<n>` is the previous round number plus one; round numbers increase strictly. `<date>` is today as
`YYYY-MM-DD` and may carry the time as `~HH:MM`, as the earlier rounds do. `<agent>` is this
skill's own name and `<model>` is the model it ran on, for example:

```markdown
## Round 3 — 2026-12-07 ~09:12 — `speclevel-review` on `<model id>`
```

`<V>` is exactly one of `APPROVED`, `CHANGES REQUESTED` or `BLOCKED`. `<b>` and `<nb>` are counts
and `<min>` is the wall-clock length of the run.

A round that repeats the previous agent and model may say so in its tail instead of naming them
again — `## Round <n> — <date> — same agent and model`, as round 2 of this specification does. The
heading still carries the number and the date, which is what the checker reads.

Everything under the verdict line, in this order:

1. blockers, citing `<file>:<line> — <what is wrong> — <what to do instead>`; a blocker without a
   line number is dropped with `UNCITED_BLOCKER_DROPPED` instead of reported;
2. non-blockers, in the same shape;
3. an optional note about missing context — a file that could not be read, an input the review
   needed and did not have.

Everything after the verdict line is free prose, but the heading and the verdict line are not: the
checker reads them and refuses a round without a date, an agent or a verdict from the closed list.

A whole round, as it lands in the file:

```markdown
## Round 3 — 2026-12-07 ~09:12 — `speclevel-review` on `<model id>`

**Verdict: CHANGES REQUESTED** · 2 blockers · 3 non-blockers · 4.1 min

1. `intent.md:92` — requirement 1.4 contradicts the CLI error table — pick one rule.
2. `tasks.md:41` — task 7 names a file no wave creates — create it in wave 1.

Non-blockers: `grill.md:18` repeats an answer already given at line 9.

Missing context: `contracts/review.md` cites a table that does not exist in the file.
```

## Step 5 — Return one line

Return exactly one line and nothing else. The calling agent needs no file hunt:

```
<VERDICT> · <n> blockers · specs/<name>/review.md
```

## The frontmatter of intent.md

After the round is written, write three fields into the frontmatter of `intent.md`: `verdict` (the
verdict word), `reviewed` (today, `YYYY-MM-DD`) and `blockers` (the blocker count). The frontmatter
is the machine-readable half of the same verdict, so a CI gate never has to parse prose.

- On `APPROVED` the lifecycle status moves to `approved`.
- On `CHANGES REQUESTED` the status the review found is restored, and `blockers` stays above zero.
- On `BLOCKED` the status the review found is restored as well.

The three fields sit beside the lifecycle ones, as in this specification:

```yaml
status: grilled
updated: 2026-12-07
verdict: CHANGES REQUESTED
reviewed: 2026-12-07
blockers: 2
```

A specification that contradicts a principle cannot reach `approved`.

## The four read-only clauses

1. The skill edits no specification file; it may only append to `review.md` and update the
   frontmatter fields `verdict`, `reviewed` and `blockers`.
2. Every blocker is cited as `<file>:<line> — <what is wrong> — <what to do instead>`; a blocker
   without a line number is dropped.
3. Blockers come first, then non-blockers, then an optional note about missing context.
4. The answer ends with exactly one verdict line.

## Verdicts and refusals

| Verdict | Condition |
| --- | --- |
| `APPROVED` | No blocker was found |
| `CHANGES REQUESTED` | At least one blocker was cited as `file:line` |
| `BLOCKED` | The specification cannot be judged: an artifact is missing or unreadable |
| `EDIT_REFUSED` | The skill was asked to change a specification file and refuses; this is not a verdict |
| `UNCITED_BLOCKER_DROPPED` | A blocker was stated without a line number and is dropped instead of reported |
| `TASK_UNCLEAR` | A task names only files or says "make it work"; the skill reports it and stops |

## Rationalization table

Each row names an excuse made just before a guess, and the action that replaces it.

| Excuse | The action |
| --- | --- |
| "The requirement is clear enough in context" | Quote the criterion; if it cannot be quoted, report a blocker |
| "The contract will be obvious from the code" | Name the file and line that states it, or report a blocker |
| "The gap is small, the worker will fill it" | The worker is not the author; report a blocker |
| "The test does not exist yet, so I cannot be wrong" | A criterion names its check; a missing check is a blocker |
| "Two readings are both defensible" | That is the blocker: state both readings and ask for one |

## An unclear task is not a task

A task that only names files, or says "make it work", is unfinished: report it as `TASK_UNCLEAR`,
stop the run, and fix the specification before any work starts. The same rule binds the execution
skill.

## The review rubric

Every `review` principle is a question the merge pass must answer, and the answer is recorded in the
round whether it passes or fails. Principles 1, 2, 3, 6, 7 and 9 are mechanical: the validator runs
them and the review does not repeat the work.

| Principle | The question | A failing answer |
| --- | --- | --- |
| 4 | Does any acceptance criterion name an implementation detail instead of an observable effect? | becomes a blocker citing `violates principle 4` |
| 5 | Does every step that can take more than a second announce itself before it blocks? | becomes a blocker citing `violates principle 5` |
| 8 | Does the grill log record every decision that fixed a scope boundary, an interface, a data shape or a non-goal — or does it only list questions that changed nothing? | becomes a blocker citing `violates principle 8` |

A finding that touches a repository rule cites it as `violates principle <n>`, so the blocker is
anchored to a rule instead of a taste.

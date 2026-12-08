# execute-spec

The execution skill: it turns a specification's `tasks.md` into verified work. It takes one
argument, the specification name, and it is an agent asset — a file the agent loads — not a CLI
command. It reads the specification, calls the CLI, and never keeps a plan of its own.

Argument: `<spec>` — the directory name under `specs/`.

## The rule that outranks the rest

The plan chooses the task. The skill never chooses a task itself: not by number, not by the one
that looks smallest, not by the one that was mentioned last. `next` from `speclevel plan` is the
only source of work. When the plan returns `next: null` the run stops and says so.

## 1. Ask the plan

```
speclevel plan <spec> --json
```

The plan carries `waves`, with every task's number, state and `blockedBy`, and one `next`. Take
`next` and nothing else. A task whose `blockedBy` holds an open manual task is reported with that
dependency and is never `next`: report the blocking task number and stop.

## 2. Preflight, before the first claim

Preflight runs once per run, before any claim, and prints one line per condition it checked — the
path and its result, the date and its age, so the reader can tell that the check happened.

- every file named in the selected task's `Files:` line exists. A missing file stops the run and
  is reported as `D_PREFLIGHT_MISSING_FILE`; nothing is claimed on a task whose files are absent.
- a source file a task will touch has not changed since the specification's `reviewed` date. A
  changed file is a warning, `D_PREFLIGHT_STALE_SOURCE`: the review is stale, the run continues.
- the `reviewed` date is recent. A specification older than 14 days warns,
  `D_PREFLIGHT_STALE_SPEC`; the run continues. Fourteen days is the default threshold, not a
  number to pick per project.

Preflight stops only on a missing file, with one exception: a bug task adds the diagnosis stop
described next. Every other condition is a warning the run carries forward and repeats in its
report.

Before the first claim of a bug task, read the `## Diagnosis` block of its brief. No command, or a
recorded `Exit: 0`, stops the run before any claim: the stop names the block (`## Diagnosis`) and
says `claim` refuses it as `E_DIAGNOSIS_MISSING`. Nothing is claimed and nothing is edited until
the brief records a command that already fails.

## 3. Claim before reading code

```
speclevel claim <spec> <task> --owner <id>
```

The claim moves the task to `[~]`, records the owner and opens the evidence file
`specs/<spec>/evidence/<task>.json`. The owner is the agent id of this run — the exact identity
the report will print, not an alias. Code is read after the claim, never before: the claim is
what tells every other agent that the task is taken.

## 4. Build the bundle

```
speclevel context <spec> <task>
```

The bundle is the working set: the requirement blocks the task names, the architecture sections
that mention its files, the contract files it names, the task block and the verification
commands. Work from the bundle. Open a file outside it only when the bundle points at that file.
When evidence exists for the task, the bundle lists the files recorded there instead of the
task's `Files:` line, because evidence is what the task really touched.

## 5. Delegate, or work in place

The delegation interface is optional and the skill is neutral about it: three operations —
`spawn`, `wait`, `collect` — and a binding that a caller injects. With a binding, the skill sends
the task envelope (spec, task, bundle, files, owner, working directory) through `spawn`, waits for
the result and normalises it with `collect`. With no binding the skill does the work itself, in
the current session, and records `D_NO_BINDING` as a note — not as a failure. A plain agent loses
only parallelism, nothing else. The skill names no runtime, imports no binding and requires none.

## 6. Verify, then close or release

Run the verification commands of the bundle in order, from the repository root, and keep their
output. A task closes only when every command exited zero:

```
speclevel done <spec> <task>
```

`done` records the files the task touched, and the skill asks `plan` again for the next task.

When a verification command fails, do not close the task:

```
speclevel release <spec> <task>
```

Report the failing command verbatim — the command line, its exit code and its output. A claim is
not evidence, a worker's word is not evidence, and "it should work" is not evidence: only a green
verification closes a task, and a red one releases it.

For a bug task the report also carries the diagnosis it started from, on its own line:
`Diagnosis: <command> (exit <code>)`. A run that claimed without one cannot produce the line, so
the omission is visible after the fact.

## 7. Manual tasks

A task whose title begins with `[M]` is manual work: a person does it. The skill never claims a
`[M]` task, never marks it done and never releases it. When the next code task is blocked by an
open `[M]` task the skill stops the run and reports the blocking task number; it does not do the
manual work to unblock itself and does not pick a different task instead.

## 8. When the task is unclear

A task block is unclear when it contradicts itself, names a file or an object that does not
exist, or says only "make it work" while listing files. The skill releases the claim and reports
the finding as `path/to/file.md:line`, with the contradiction quoted. The specification is fixed
first; code is written against a clear task and never against a guess.

## Rationalization table

| The excuse | Why it is wrong | Do this instead |
| --- | --- | --- |
| "It is one file, the claim can wait." | The claim is what stops a second agent from taking the same task; an unclaimed edit is work that may be thrown away. | `speclevel claim` before the first read. |
| "The plan already said 7, so 7 is confirmed." | The plan was true when it was read; `done` changes it, and a stale number can already be claimed. | Ask `plan` for `next` again. |
| "Preflight passed yesterday." | Files move, branches merge, and yesterday's tree is not today's. | Run preflight and print its lines. |
| "I know what the code looks like, the bundle can wait." | The bundle is the specification's own reading of the task; memory of the code is not a requirement. | Build the bundle before reading code. |
| "I will just start the next task I can see." | A task picked by hand ignores `blockedBy`, the waves, and the manual marker. | Use only `next` from the plan. |

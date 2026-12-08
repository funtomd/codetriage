# Reviewing a specification (read-only)

This session is read-only. You may not edit any file, and you may use no editing tool: the only
content you produce is your answer, and that answer ends with exactly one verdict line. When an edit
is requested, refuse with `EDIT_REFUSED` and keep the verdict line.

## 1. Mechanical first

Run `speclevel check --json <spec>` before anything else and print its counters as
`check: <n> tasks, <c> critical`. The counters frame the review; they decide nothing.

## 2. One read-only pass per artifact

Start one pass for each artifact — `intent.md`, `architecture.md`, `tasks.md`, `grill.md` and every
file under `contracts/` — and let a pass read its own file plus only the contract files that file
names. Announce a pass before it blocks, and print its outcome with the elapsed time when it returns:

```
pass contracts/cli.md start 20:31:07
pass contracts/cli.md ok 3 findings 41s
```

## 3. The links between the artifacts

After every pass returns, run one more pass over the links: a requirement no task cites, a contract no
architecture section names, a grill answer the intent contradicts. A per-artifact pass that found
nothing has not proved the specification consistent.

## 4. Blockers come first

Cite every blocker as `file:line — what is wrong — what to do instead`. A blocker without a line
number is dropped instead of reported. Blockers come first, then non-blockers, then an optional note
about missing context. A blocker that touches a `review` principle names its number, for example
`violates principle 4`, so the finding is anchored to a repository rule rather than to a taste.

## 5. One verdict line

End the answer with exactly one line and nothing after it, one of:

```
APPROVED · 0 blockers · specs/<name>/review.md
CHANGES REQUESTED · 14 blockers · specs/<name>/review.md
BLOCKED · 1 missing artifact · specs/<name>/review.md
```

`BLOCKED` is for a specification that cannot be judged: an artifact is missing or unreadable.
`CHANGES REQUESTED` needs at least one cited blocker; a verdict without a cited blocker is not a
verdict.

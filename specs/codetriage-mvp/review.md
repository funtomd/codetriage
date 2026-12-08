# Review: codetriage-mvp

## Round 1 — 2026-12-08 ~17:12 — `speclevel-review` on `deepseek-v4.1-flash`

**Verdict: CHANGES REQUESTED** · 5 blockers · 5 non-blockers · 3.2 min

`check: 15 tasks, 0 critical` (lane `heavy`).

### Blockers

1. `intent.md:59` — criterion 1.4 refuses a missing path argument with `E_NO_INPUT` and exit 2, while
   `contracts/cli.md:15` and `contracts/cli.md:22` and `architecture.md:291` make `path` optional and default it
   to `.`; a worker cannot both default and refuse — drop "missing" from 1.4 (keep "not a directory or
   unreadable"), keep the `.` default, and make the CLI test in task 1 assert the default instead of the refusal.
2. `architecture.md:134` — the data model gives `loc` the owner `own/lines`, while `contracts/analyzer.md:42`
   says `loc` and `language` belong to the walk and are not claimable, and `contracts/analyzer.md:41` leaves
   `loc` out of `Field`; task 5 makes the line adapter emit `loc` and task 3's walk emits neither — name one
   owner (the walk, as the contract says) and align the `Field` list, `provides`, the merge/conflict rule and
   the task 3 and task 5 descriptions with it.
3. `intent.md:108` — criterion 5.5 forbids any analyzer name in a file outside `src/adapters/`, yet
   `architecture.md:107` and `tasks.md:159` put the built-in table of the five analyzers in
   `src/core/defaults.js`, and `architecture.md:80` / `tasks.md:179-180` require a test that fails when such a
   name appears under `src/core/**`; the criterion, the table and the test cannot all hold, and the rule as
   written also contradicts principle 7 — narrow 5.5 to "no analyzer name reaches `metrics/v1` or a consumer"
   and let the test read `src/core/` except the registry table (or move the table under `src/adapters/`).
4. `intent.md:163` — criterion 10.2 makes *every* analyzer an optional peer dependency, but three of the five
   (`own/lines`, `own/cycles`, `own/python-imports`) ship inside `src/adapters/` with no package at all, and
   `tasks.md:12` and `grill.md:51` demand "six optional peer dependencies" while `package.json:23-26` declares
   two (`dependency-cruiser`, `jscpd`) — say "every external analyzer", name those two, and change six to two.
5. `tasks.md:40` — task 3 declares `src/core/runtime.js` as an input, produced by task 2, but both sit in wave 0
   (`tasks.md:233`) with `dependsOn: []` and no `after` edge, so they run in parallel and the input cannot exist
   when task 3 needs it — add `"3": ["2"]` to the `after` map or move task 3 to wave 1.

### Non-blockers

- `architecture.md:230` — "the effective maximum is 68 of 100" does not follow from the weights: with `rloc`,
  `dup_lines` and `in_cycle` available the maximum is 85, and the three absent terms total 15; the record also
  carries four null fields, `complexity` among them, though only three are weighted — say 85, and "four fields
  null, three of them weighted".
- `architecture.md:41` — the file tree gives `src/core/registry.js` "built-in table + configuration file" and
  omits `src/core/defaults.js`, which `architecture.md:107`, `tasks.md:159`, `tasks.md:176` and `tasks.md:204`
  require; add `defaults.js` to the component table and the tree so task 2 does not put the table in the
  registry.
- `intent.md:175` — "dominated by files a human recognises as worth opening first" has no threshold and no
  observation a reader can apply; give it a countable reading (for example at least 15 of 20, each explainable
  from its own record) so task 14's note can be judged rather than felt.
- `contracts/metrics-v1.md:62` — `E_CONFIG` acquires a second condition (`slice.schema` is not `metrics/v1`)
  that `architecture.md:279` and `contracts/cli.md:43` do not carry; keep the library-only case out of the CLI
  error table or state it in all three places.
- `architecture.md:270` — the resolver section reports a measurement ("8 edges resolved, 0 unresolved") against
  a fixture that does not exist in this repository; cite the fixture path or mark it as prototype evidence the
  pilot run will confirm, so the claim is not read as evidence for code that has not been written.

### Missing context

None: every artifact was readable. The product source does not exist yet, so no criterion was checked against
code; the review judged the specification against the owner's brief and `principles.md`.

## Round 2 — 2026-12-08 ~17:24 — `speclevel-review` on `deepseek-v4.1-flash`

**Verdict: CHANGES REQUESTED** · 1 blocker · 5 non-blockers · 5.8 min

`check: 15 tasks, 0 critical` (lane `heavy`).

### Blockers

1. `intent.md:71` — criterion 2.4 says a file "reported by no analyzer" still carries `loc` and `rloc` filled,
   but after the ownership fix the line counter reports every candidate file, so the antecedent can only hold
   when that counter is disabled — and in exactly that case `contracts/analyzer.md:44` and
   `contracts/metrics-v1.md:21` say both fields are `null`; the criterion is vacuous on a default run and false
   on the only run that exhibits it, and its named check `test/files.test.js` sits in task 3, whose walk
   (`tasks.md:42-43`) returns paths and languages and whose inputs (`tasks.md:40`) contain no line counter —
   rewrite 2.4 as "a file found by the walk SHALL appear exactly once in `metrics.ndjson`, whether or not any
   analyzer reported a fact for it, with `loc` and `rloc` from the line counter or `null` when it is disabled
   and every other field `null`", and point its check at `test/slice.test.js`, which task 12 already owns.

### Non-blockers

- `architecture.md:294` — the `E_NO_INPUT` row still lists "the path argument is missing", which
  `contracts/cli.md:15`, `contracts/cli.md:41`, `intent.md:59` and the CLI test of `tasks.md:17` have all
  removed in favour of the `.` default; delete the clause so the three error tables agree and no worker writes a
  dead refusal branch.
- `architecture.md:42` — the file-tree comment still reads `registry.js  # built-in table + configuration file`,
  while `architecture.md:19` and `architecture.md:116-120` put the list in `src/adapters/index.js`; update the
  comment so the tree cannot be read as the older layout.
- `contracts/analyzer.md:5` — "one entry in the built-in table" still names a table that no file owns now that
  the list lives in `src/adapters/index.js`; say "one entry in `src/adapters/index.js`".
- `contracts/analyzer.md:42` — "the seven metrics a record can carry besides `v`, `path` and `language`" is
  followed by eight names (`loc`, `rloc`, `dup_lines`, `in_cycle` and the four complexity fields); say eight.
- `intent.md:175` — criterion 11.3 requires every top-20 entry to satisfy one of three facts, with no case for a
  repository that holds fewer than twenty such files (the Python bot may); allow the short case — "where fewer
  than twenty files qualify, every entry that exists qualifies" — so task 14's note cannot be blocked by
  arithmetic rather than by a finding.

### Round 1 re-check

All five round-1 blockers are gone: the path default is consistent across `intent.md:59`, `contracts/cli.md:15`
and `contracts/cli.md:41`; `loc` and `rloc` have one owner, `own/lines`, in `architecture.md:142-143`,
`contracts/analyzer.md:41-44` and task 5, with the walk returning paths and languages; the five analyzer names
now live only in `src/adapters/index.js`, which criterion 5.5, the conformance test and the core's argument can
all satisfy; criterion 10.2, `grill.md:47-53` and `tasks.md:12` say two optional peer dependencies, matching
`package.json:23-26`; and `src/core/runtime.js` is owned by task 3 with no ordering edge needed, task 12 taking
it from wave 0. The effective maximum is 85 with `complexity` explained as a non-term, and the resolver
evidence is labelled as a probe the task 8 fixture and the task 14 pilot confirm.

### Missing context

None: every artifact was readable. The product source does not exist yet, so no criterion was checked against
code; the review judged the specification against the owner's brief and `principles.md`.

## Round 3 — 2026-12-08 ~17:27 — `speclevel-review` on `deepseek-v4.1-flash`

**Verdict: APPROVED** · 0 blockers · 2 non-blockers · 6.2 min

`check: 15 tasks, 0 critical, 1 warn, 1 info` (lane `heavy`), exit 0. The warn appears only once the frontmatter
leaves `draft`: on the same text as round 2 the counters were `0 critical, 0 warn, 0 info`, and the graph check
that produces `tasks.md:64 GRAPH_UNOWNED_INPUT` runs against a non-draft specification. It is named below and
does not touch an implementation.

### Blockers

None. The round-2 blocker is gone: criterion 2.4 at `intent.md:71` no longer turns on a state the schema
defines the other way — a walked file now appears with `loc` and `rloc` from the line counter and `null` in
`in_cycle` and `dup_lines`, which is exactly what `contracts/analyzer.md:41-44` and
`contracts/metrics-v1.md:18-26` say, and its check `test/slice.test.js` belongs to task 12 (`tasks.md:160`),
the task that produces the record. Task 3's requirement line is `2.5, 3.2` (`tasks.md:48`), task 5 still fills
the two counts (`tasks.md:73`) and task 12 still carries 2.4 (`tasks.md:171`), so the requirement keeps a
producer and a check.

The four residue items are confirmed in the current text: `architecture.md:294` no longer lists a missing path
argument, `architecture.md:42` describes the registry as "the enabled analyzers of a given list, plus the
configuration", `contracts/analyzer.md:5` says "one entry in the adapter list beside them",
`contracts/analyzer.md:42` says eight metrics over the eight names it lists, and `intent.md:175` now gives the
short case for a repository with fewer than twenty qualifying files.

### Non-blockers

- `intent.md:71` — the criterion names the line counter as the source of `loc` and `rloc` and does not repeat the
  disabled case, while `intent.md:69` (2.2), `intent.md:104` (5.1) and `contracts/analyzer.md:44` make a disabled
  counter yield `null`; the general rule governs and the schema is unambiguous, so this changes nothing a worker
  builds — add ", or `null` when the line counter is disabled" to the sentence if the wording is ever touched
  again.
- `tasks.md:64` — the mechanical layer's `GRAPH_UNOWNED_INPUT` reports task 5 consuming `test/fixtures/walk`,
  which no task outputs under that exact name; task 3 does output the five files inside it (`tasks.md:39`), so
  the directory exists when task 5 runs in wave 1 and nothing is missing at build time — list the same five
  paths in `tasks.md:67` instead of the directory if the warn is to be cleared, but no worker is blocked by it.

### Missing context

None: the delta was read against `intent.md`, `tasks.md`, `architecture.md` and `contracts/analyzer.md` in full,
with `contracts/metrics-v1.md`, `contracts/cli.md`, `contracts/mcp.md` and `grill.md` re-read where their text
touches the changed sentences.

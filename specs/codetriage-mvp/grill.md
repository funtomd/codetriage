# Grill: codetriage-mvp

Every question asked before this specification was written, the owner's answer, and what the answer changed.

### Q1. Which languages must 0.1 analyse, and with what?

**Answer.** TypeScript and JavaScript through `dependency-cruiser` and `jscpd`, and Python as well, whose import
graph needs its own resolver decision; the resolver itself is the architect's choice, to be named in the
architecture document with a fallback and the exact command, because two of the three pilot repositories are
TypeScript and the third is Python. A language outside those two stacks waits.

**Change.** Requirement 7 exists as a requirement of its own, the analyzer list gained the Python adapter and
its standard-library scanner, the language map closed at four entries, and the Python resolver became a section
of the architecture document with a named choice and a named fallback.

### Q2. Does 0.1 measure complexity?

**Answer.** No. No `ccsh`, and no Java runtime behind it, so `complexity` and `logic_complexity` are `null` in
0.1 and the product does not pretend to estimate them from tokens.

**Change.** The four complexity fields are `null` in the schema table of the architecture document, their
weights stay in the ranking formula with the note that they are unused, `unavailable` in the ranking metadata
names them so a low score is not misread as a healthy file, and the non-goals reject a complexity engine.

### Q3. Which artifacts does one slice write?

**Answer.** `metrics.ndjson` and `triage.html` only: no SARIF report, no server product, no network access, and
nothing else in the target repository.

**Change.** Requirement 1 names the two artifacts and forbids a third write, the MCP server computes its slice in
memory instead of reading a third artifact, the review of the data impact states that scratch files live only in
the system temporary directory, and every wider output became a non-goal.

### Q4. How does the product grow when the fifth and then the eighth analyzer arrives?

**Answer.** As a core that unifies analyzers, with adapters, a registry and consumers: a new analyzer is a new
adapter file, one registry entry and one fixture test, and nothing else changes. An absent, broken or slow
adapter yields `null` fields and a warning, never a failed run, and no analyzer's name or field leaks into the
core or into the schema.

**Change.** Requirement 5 carries the registry as an observable behaviour, the architecture document gained the
five rules and the worked example of adding an analyzer, `contracts/analyzer.md` holds the interface, the
failure guard became part of task 2, and task 15 writes the guide a new adapter is added from.

### Q5. What may the package install or depend on at runtime?

**Answer.** Nothing of its own: it is installable as a library, the two external analyzers are optional peer
dependencies the user installs when they want them, the three built-in ones ship inside the package, and there is
no build step that needs a compiler on the user's machine.

**Change.** The packaging decision became plain ECMAScript modules on the Node.js LTS runtime with the standard
library test runner, the manifest declares no dependency and no development dependency and two optional peer
dependencies, requirement 10 states it as an observable property, and a packaging test enforces it.

### Q6. What proves the MVP before 0.1 is published?

**Answer.** A pilot gate on three repositories of different stacks — the NestJS service, the Nuxt application
and the Python bot — plus a run where the analyzers are absent, which must still exit zero with `null` in the
unmeasured fields.

**Change.** Requirement 11 was written as the acceptance requirement, task 14 runs the three repositories and
records exit code, counts, timings and the top-20 in a measurement note, and the degraded run became a criterion
rather than an anecdote.

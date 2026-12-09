# Principles

The rules this repository is judged against. Every rule carries a `Check:` line, because a rule
without a check is advice an agent may ignore. `speclevel check` runs the mechanical ones; the review
answers the others and cites the number.

1. **Nothing of its own to install at runtime** — `codetriage` ships no runtime dependencies; the
   analyzers it drives are peer dependencies the user installs when they want them.
   Check: mechanical no-dependencies

2. **Every specification carries a grilled decision log** — the questions, the answers given by the
   owner, and what each answer changed, written before the specification.
   Check: mechanical grilled-log

3. **Every error code has a stated condition** — a code without the condition that produces it is a
   wish with a number.
   Check: mechanical error-conditions

4. **Specifications live in `specs/` and nowhere else** — an agent directory holds configuration,
   never a specification.
   Check: mechanical spec-root

5. **The repository is written in English** — code, CLI messages, specifications, contracts,
   templates and skills are English.
   Check: mechanical language-boundaries

6. **An absent analyzer is a missing number, never a failure** — a slice with no `jscpd` installed
   reports `dup_lines: null` and still exits 0; only a broken *core* may fail.
   Check: review Does every analyzer-touching path degrade to `null` and keep the exit code of a
   successful slice?

7. **The core never learns an analyzer's name** — no field, branch or message in the core is specific
   to one analyzer; adding or removing one changes adapters and the registry only.
   Check: review Does any core file or schema field name a specific analyzer?

8. **Requirements describe observable behaviour** — a criterion states what a user or a caller can
   observe, never a function, a module or a data structure.
   Check: review Does any acceptance criterion name an implementation detail instead of an observable
   effect?

9. **The ranking is a stated decision, not a constant** — the formula, its weights and the reason for
   the order are written where the reader can challenge them.
   Check: review Is the ranking formula stated with its inputs and weights, and is the default
   justified rather than asserted?

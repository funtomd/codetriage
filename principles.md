# Principles

The rules this repository is judged against. Every rule carries a `Check:` line, because a rule
without a check is advice an agent may ignore. `speclevel check` runs the mechanical ones; the review
answers the others and cites the number.

1. **Analyzers are vendored dependencies, not the user's job to install** — `dependency-cruiser` and
   `jscpd` are declared `dependencies` and installed by our own postinstall, so one `npm install` brings
   them and the user runs no analyzer-install command. The package still ships no analyzer code of its own:
   the analyzers it drives stay external. This amends the former "no runtime dependencies" rule — the
   dependencies are intentional and limited to the analyzers we vendor on purpose.
   Check: review Do the declared `dependencies` stay limited to the analyzers we vendor on purpose, and
   does the package still ship no analyzer code of its own?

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

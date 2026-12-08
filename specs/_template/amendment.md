---
status: TBD
revision: TBD
affects: TBD
evidence: NEEDS CLARIFICATION: a file:line or a command output that proves the need
---

<!--
`status` is one of draft, approved, applied, rejected. `revision` names the specification revision the
amendment applies to, and `affects` lists at least one task number or contract id it changes.
`evidence` is part of the artifact, not a note beside it: a delta review reads it instead of
rediscovering the fact. Replace every placeholder marker before the amendment is reviewed.
-->

# Amendment NNN-<slug>

An amendment changes an acceptance criterion, a contract field, an error code, a boundary or a
non-goal. `## Fragments` names the exact text that changes, one before-and-after pair per fragment, so
a delta review reads the change instead of the whole specification.

## Fragments

### `contracts/example.md`

before:

```markdown
NEEDS CLARIFICATION: the exact text as it stands today
```

after:

```markdown
NEEDS CLARIFICATION: the exact text that replaces it
```

<!-- Optional: keep this section only when the amendment adds work. It uses the task grammar, so
`amend apply` can append the tasks and rewrite the graph.
## New tasks

- [ ] <N>. NEEDS CLARIFICATION: the task this amendment adds
-->

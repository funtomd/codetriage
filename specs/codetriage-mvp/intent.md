---
kind: heavy
status: draft
branch:
started:
shipped:
archived:
verdict:
reviewed:
blockers:
updated: 2026-12-08
---

<!--
`status` is one of the six lifecycle states, forward only: draft, grilled, approved, in-progress,
shipped, archived. A field is left empty until the state that writes it; `updated` changes on every
transition, and the review fields (`verdict`, `reviewed`, `blockers`) are written by a review round.
`kind` names the lane and this template is the heavy one; a light specification has no intent.
-->

# Intent: codetriage-mvp

This specification builds the behaviour named below for the people who use it, so that a reader
knows what will exist once the work ships, what will not, and how each claim is proven. Replace
every placeholder marker with a real answer before the specification is questioned.

<!-- Optional: keep this section only when the round deliberately leaves neighbouring work out.
Say where that work is tracked instead.
## Out of Scope

- The neighbouring work this specification does not attempt, and where it lives.
-->

## Scope

- The commands, files and behaviours this specification owns.
- What a reader can verify by running the checks named in the acceptance criteria.

## Non-Goals

- The neighbouring problems this specification leaves untouched, so a reader stops expecting them.

### Requirement 1: The first command writes the initial layout

As a project author, I want the first command to lay down the initial files, so that a project
starts from a known layout.

#### Acceptance Criteria

1. WHEN the first command runs on an empty directory THEN THE SYSTEM SHALL write the documented layout (check: `test/example.test.js`).
2. WHEN the first command runs a second time THEN THE SYSTEM SHALL report each planned file as unchanged (check: `npm test`).

### Requirement 2: NEEDS CLARIFICATION

As a NEEDS CLARIFICATION role, I want NEEDS CLARIFICATION, so that NEEDS CLARIFICATION.

#### Acceptance Criteria

1. WHEN the trigger is named THEN THE SYSTEM SHALL state the observable result (check: TBD).

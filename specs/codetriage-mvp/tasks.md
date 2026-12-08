Mode: stabilize

# Tasks: codetriage-mvp

A task is a unit a single worker can finish and prove. Each block names the files it touches, what
it outputs, what it consumes and the tests that prove it. A title that starts with `[M]` marks
manual work — an external account, a signature, a production switch — and no agent claims,
completes or releases it. A manual task may stay open for as long as it must, and any task that
depends on it waits.

- [ ] 1. Write the example module
  - Files: `src/example.js`, `test/example.test.js`
  - Outputs: `src/example.js`, `test/example.test.js`
  - Inputs: none
  - The module parses its input and returns a result object; the owning test covers the accepted
    value and the refusal.
  - _Type: backend_
  - _Requirements: 1.1_
  - _Tests: mvp_

- [ ] 2. [M] Record the external account
  - Files: `docs/accounts.md`
  - Outputs: `docs/accounts.md`
  - Inputs: `src/example.js`
  - A human signs up for the external account, records the identifier in the note, and the next
    task may read it. NEEDS CLARIFICATION: name the account and where the identifier lives.
  - _Type: docs_
  - _Requirements: 2.1_
  - _Tests: no_

## Task Dependency Graph

```json
{
  "waves": [ { "id": 0, "tasks": ["1", "2"], "dependsOn": [] } ],
  "after": { "2": ["1"] }
}
```

A task in a wave starts after every wave it depends on, and after every earlier wave when
`dependsOn` is absent. The `after` map states the order inside a wave, and the block order in this
file follows the waves.

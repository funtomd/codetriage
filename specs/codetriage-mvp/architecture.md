# Architecture: codetriage-mvp

How the behaviour in `intent.md` is built: the components that carry it, the data it keeps, the
failures it reports, the command surface it exposes, what it does to existing data and how it is
proven. Every section opens with one example line, so the shape is visible before it is filled.

## Components

| Component | Path | Responsibility |
| --- | --- | --- |
| example module | `src/example.js` | parses its input and returns a result; it touches no file of its own |

A module that reaches the outside world — the filesystem, the network, the clock, the process
environment — receives that access through a port, so every other module stays testable in memory.
Add one row per component; TODO until the table covers the whole tree.

```text
src/
├── example.js        # one line per module, the role in a few words
└── NEEDS CLARIFICATION
```

## Data Model

State what is stored, in which file or table, and which fields each record carries. Name the key,
the value types and what a second run finds after the first one wrote. A model that fits in one
sentence still gets that sentence.

## Error Model

| Code | Condition | Exit |
| --- | --- | --- |
| `E_CONFIG` | the configuration file is unparsable | 2 |

Every failure carries a code, a condition and an exit code: `0` success, `1` a check found a
problem, `2` the input or the environment is wrong. Add one row per refusal; FIXME until every
refusal in the code is listed here.

## CLI Surface

| Command | Meaning | Exit |
| --- | --- | --- |
| `codetriage-mvp run` | NEEDS CLARIFICATION: one row per command and flag | 0 |

## Data Impact

Which existing data this work reads, rewrites or deletes, and what a reader keeps after an upgrade.
Write that nothing outside the project directory is touched when that is the whole answer; the
section states the impact even when the impact is empty.

## Testing

| Layer | Where | What proves it |
| --- | --- | --- |
| unit | `test/example.test.js` | one test per behaviour, named after the requirement it covers |
| end to end | `test/cli.test.js` | the command form exercised through its real entry point |

Every behaviour a task marks as tested carries one owning test, and no behaviour is asserted by two
files.

## Contracts

Public interfaces live under `contracts/`, one file per domain. Every file is named here, and no
file is named that does not exist:

- `contracts/example.md` — the example interface: one operation, its inputs, its outputs and its
  error table.

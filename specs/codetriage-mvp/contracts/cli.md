# Contract: cli

The two commands a user types. The command line is a thin shell: it parses arguments, calls the library and
maps a refusal to an exit code. Every behaviour a user can observe is here; nothing here names a module.

## Interface

```sh
codetriage slice [path] [--out <dir>] [--config <file>]
codetriage mcp   [path] [--config <file>]
codetriage --help
codetriage --version
```

`path` defaults to `.`, so a bare `codetriage slice` slices the working directory. `--out` defaults to `path`.
The configuration file defaults to `<path>/codetriage.config.json` and is optional.

## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `path` | directory | no | the repository to slice; must exist and be readable |
| `--out` | directory | no | where the two artifacts are written; created when missing |
| `--config` | file | no | a configuration file to read instead of the default one |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `metrics.ndjson` | file | the `metrics/v1` records, written into `--out` |
| `triage.html` | file | the human page, written into `--out` |
| stdout of `slice` | nothing | a successful slice writes no line to stdout, so the command pipes cleanly |
| stderr | lines | one line per warning, each naming the analyzer and its reason, plus one summary line with the counts and the elapsed time |
| stdout of `mcp` | JSON-RPC frames | only protocol frames, one JSON object per line; every diagnostic goes to stderr |
| exit code | integer | `0` the command did its work, `2` the input or the environment was wrong |

## Errors

| Code | Condition | Exit |
| --- | --- | --- |
| `E_NO_INPUT` | the path argument is not a directory, or cannot be read | 2 |
| `E_USAGE` | the subcommand or a flag is unknown, or a flag lacks its value | 2 |
| `E_CONFIG` | the configuration file is unparsable, or names an unknown key, analyzer or module | 2 |
| `E_REGISTRY_CONFLICT` | two enabled analyzers claim one field for one language | 2 |
| `E_WRITE` | an artifact cannot be written into the directory `--out` names | 2 |

An absent analyzer is not an error: it produces a warning on stderr and `null` fields, and the exit code stays
`0`. Every refusal above prints its code, the offending value and one sentence of repair on stderr, and writes
no artifact at all — a half-written pair is never left behind, because both files are rendered in memory before
the first is written.

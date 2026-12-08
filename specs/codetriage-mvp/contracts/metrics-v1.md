# Contract: metrics-v1

The record `codetriage` writes: one JSON object per line in `metrics.ndjson`, one line per file. A consumer
reads it as a stream and may rely on nothing beyond this file: the key set, the value types, the meaning of
`null`, the order of the keys and the order of the lines.

## Interface

```json
{"complexity":null,"dup_lines":12,"in_cycle":true,"language":"typescript","loc":689,"logic_complexity":null,"long_method":null,"max_cx_per_fn":null,"path":"src/a/b.ts","rloc":581,"v":1}
```

One line is one `FileRecord`:

| Key | Type | Null allowed | Meaning |
| --- | --- | --- | --- |
| `complexity` | integer | yes | reserved for a file-level complexity analyzer; `null` in 0.1 |
| `dup_lines` | integer | yes | number of distinct lines of this file covered by any clone |
| `in_cycle` | boolean | yes | true when this file is a member of an import cycle |
| `language` | string | no | one of `typescript`, `javascript`, `vue`, `python` |
| `loc` | integer | yes | physical lines in the file; `null` only when the line counter is disabled |
| `logic_complexity` | integer | yes | reserved for a cognitive-complexity analyzer; `null` in 0.1 |
| `long_method` | integer | yes | reserved for a method-length analyzer; `null` in 0.1 |
| `max_cx_per_fn` | integer | yes | reserved for a per-function complexity analyzer; `null` in 0.1 |
| `path` | string | no | repository-relative path, POSIX separators, no leading `./` |
| `rloc` | integer | yes | lines holding at least one non-whitespace character; `null` only with the line counter disabled |
| `v` | integer | no | the schema version, `1` |

Who writes this file: the `slice` command and the library serializer (`toNdjson`). Who reads it: a user, a CI
snapshot diff, and any agent that would rather read a file than start the server. The in-memory `Slice` holds
the same fields without `v`; the annotation and the ranking are additions the reader makes.

Stable properties, which a test asserts and a consumer may rely on:

1. The key set is exactly the eleven keys above, in exactly that alphabetical order, on every line.
2. The rows are sorted by `path` in byte order.
3. `null` means "not measured"; an unmeasured field is never `0` and never `false`.
4. The file is UTF-8 without a byte-order mark, and every line ends with one `\n`, including the last.
5. The same repository state produces byte-identical output on any machine, in any directory, at any time.
6. A new field is a minor version; a renamed or removed field is a major version and changes `v`.

## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `slice.files` | `FileRecord[]` | yes | the joined per-file model, one entry per candidate file |
| `slice.schema` | string | yes | must equal `metrics/v1`; another value is a programming error, not a user error |
| analyzer results | `AnalyzerResult` | no | the only source of every non-null field except `v` |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `metrics.ndjson` | file | one `FileRecord` per line, canonical order, sorted by `path` |
| the return of `toNdjson` | string | the same bytes the file holds, so a caller can compare without writing |

## Errors

| Code | Condition | Exit |
| --- | --- | --- |
| `E_WRITE` | the artifact cannot be written to the directory `--out` names | 2 |

A `slice` whose schema is not `metrics/v1` is a programming error inside the caller, not a refusal of the tool:
the serializer asserts it and throws, because no user input can produce it.

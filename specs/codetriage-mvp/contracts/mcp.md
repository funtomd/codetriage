# Contract: mcp

The three tools an agent calls, and the framing they arrive in. The server is a consumer: it computes one
slice, keeps it in memory, and answers every tool from that slice. It never calls an analyzer per request.

## Interface

JSON-RPC 2.0 over stdio, one JSON object per line, in both directions. The server implements four methods and
the one notification a client sends after `initialize`:

| Frame | Direction | Answer |
| --- | --- | --- |
| `initialize` | client to server | `protocolVersion`, `capabilities: { tools: {} }`, `serverInfo: { name, version }` |
| `notifications/initialized` | client to server | no answer, per the notification rule |
| `tools/list` | client to server | exactly three tool descriptors, each with `name`, `description` and `inputSchema` |
| `tools/call` | client to server | `{ content: [{ type: "text", text: <json> }], isError: false }` |
| `ping` | client to server | `{}` |

`protocolVersion`: the server implements the tool subset of `2025-06-18` and answers with the client's
requested version when that version is one it can serve, otherwise with its own. The three field names of the
result are stable across the versions of this contract.

Two protocol versions are served today, `2025-06-18` and `2026-07-28`; both use the same four frames and the same
result shape, so a client of either version gets the same three tools.

### Tool schemas

| Tool | Input | Payload |
| --- | --- | --- |
| `worst_files` | `{ metric?: "score"\|"loc"\|"rloc"\|"dup_lines"\|"complexity"\|"logic_complexity"\|"max_cx_per_fn"\|"long_method"\|"in_cycle", n?: integer 1..1000, path?: string }` | `{ metric, n, weights, total, excluded, files: [FileRecord & { score }] }` |
| `cycles` | `{}` | `{ total, groups: [{ kind, members: [string] }] }` |
| `duplicates` | `{ path?: string }` | `{ total, pairs: [{ a: { path, start, end }, b: { path, start, end }, lines, tokens }] }` |

`metric` defaults to `score`, `n` to `20`, `path` to the whole repository. `path` on `worst_files` is a prefix
filter over `path`; on `duplicates` it keeps only pairs that touch a file under that prefix. A ranking by a
single field excludes files whose value is `null` and reports the count in `excluded`; a ranking by `score`
never excludes a file.
## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `path` (command argument) | directory | no | the repository to slice once, lazily, on the first tool call |
| `--config` | file | no | the configuration the slice uses |
| `metric` | string | no | the field to rank by; outside the enum is invalid params |
| `n` | integer | no | how many files to return; outside 1..1000 is invalid params |
| `path` (tool argument) | string | no | a repository-relative prefix; a value that matches no file returns an empty list, not an error |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `content[0].text` | string | the JSON payload above, compact, no pretty-printing |
| `isError` | boolean | `false` for a valid call, including one that matched no file |
| `error` | object | a JSON-RPC error for a malformed frame, an unknown method, an unknown tool or an argument outside its schema |
| stdout | frames | nothing but frames; a warning is written to stderr, because one stray line breaks a client |

## Errors

| Code | Condition | Exit |
| --- | --- | --- |
| `E_MCP_PROTOCOL` | a line on stdin is not a JSON-RPC 2.0 object; answered as `-32700` and the server keeps serving | 0 |
| `E_NO_INPUT` | the path argument is not a directory; reported before the transport starts | 2 |
| `-32600` | the frame is JSON but not a valid request object | 0 |
| `-32601` | the method or the tool name is unknown | 0 |
| `-32602` | an argument is outside its schema, or `n` is out of range | 0 |

The server exits `0` when stdin closes. It never exits because of a bad request: a client that sends garbage
gets an error frame and the next frame is still answered, so a single broken call does not kill the session.

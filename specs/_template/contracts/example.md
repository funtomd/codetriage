# Contract: example

One public interface per file. This file defines the example operation, the inputs a caller passes,
the outputs a caller may rely on and the failures a caller must handle.

## Interface

```js
// One exported function per contract. The signature is the promise, and a caller may rely on
// nothing beyond it.
export function example(input) {
  // NEEDS CLARIFICATION: one line per behaviour the caller may rely on.
  return { ok: true, value: input.value };
}
```

Name who calls this operation, why it is public, and what stays private behind it.

## Inputs

| Input | Type | Required | Meaning |
| --- | --- | --- | --- |
| `value` | string | yes | the value the operation parses and returns unchanged |

## Outputs

| Output | Type | Meaning |
| --- | --- | --- |
| `ok` | boolean | true when the operation accepted the input |
| `value` | string | the parsed value, present only when `ok` is true |

## Errors

| Code | Condition | Exit |
| --- | --- | --- |
| `E_EMPTY_VALUE` | `value` is empty or missing | 2 |

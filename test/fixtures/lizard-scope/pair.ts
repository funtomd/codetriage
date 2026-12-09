// Three sequential branches in one function: cyclomatic 4, cognitive 3. A file whose two
// aggregates are equal cannot prove the adapter puts the right one in the right field.
export function stepped(a: number, b: number, c: number): number {
  if (a) {
    return 1;
  }
  if (b) {
    return 2;
  }
  if (c) {
    return 3;
  }
  return 0;
}

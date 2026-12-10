export function Card(props: { a: number; b: number; c: number; d: number }) {
  if (props.a) {
    return 1;
  }
  if (props.b) {
    if (props.c) {
      return 2;
    }
  }
  if (props.d) {
    return 3;
  }
  return 0;
}

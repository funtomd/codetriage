// A .mts file whose only function is an arrow: the C-like fallback does not recognise
// it at all (it reports a function named `if` with CCN 1), so this fixture is what
// proves the TypeScript reader is the one doing the reading.
export const handler = (x: number) => {
  if (x > 1) {
    return 1;
  }
  return 0;
};

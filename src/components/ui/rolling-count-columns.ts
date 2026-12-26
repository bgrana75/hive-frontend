/**
 * Which characters of a count change when it goes from one shown text to the next (pure; the
 * `RollingCount` animation slides only those). Texts are compared right-aligned, as numbers are read:
 * "99" → "100" changes every column, "86" → "87" only the last, "1.2K" → "1.3K" only the "3".
 */
export interface CountColumn {
  char: string;
  changed: boolean;
}

export function rollColumns(from: string, to: string): CountColumn[] {
  const offset = from.length - to.length;
  return [...to].map((char, index) => {
    const before = from[index + offset];
    return { char, changed: before === undefined || before !== char };
  });
}

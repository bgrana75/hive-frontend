/**
 * The items of a Load-more list's pages, each once (the ONE de-duplication of every paged list): an
 * item already shown on an earlier page, or in `shownElsewhere` (pinned posts above the list), is
 * left out wherever it comes again. Keyed by what identifies the thing itself (a post's or snap's
 * content key, a user's name), never by a row id: a page read from the mirror and one read from the
 * chain give the same post different ids. Each item carries the page it came from (its `asOf`).
 * Pure.
 */
export function uniqueItems<P, T>(
  pages: readonly P[],
  itemsOf: (page: P) => readonly T[],
  keyOf: (item: T) => string,
  shownElsewhere: ReadonlySet<string> = new Set(),
): { item: T; page: P }[] {
  const seen = new Set(shownElsewhere);
  return pages.flatMap((page) =>
    itemsOf(page).flatMap((item) => {
      const key = keyOf(item);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ item, page }];
    }),
  );
}

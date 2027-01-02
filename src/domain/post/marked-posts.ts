import { z } from "zod";

import { contentKey, type ContentTarget } from "@/domain/content/content";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";

/**
 * A private list of posts the reader marked, newest mark first (Saved: src/domain/bookmark; Not
 * interested: src/domain/not-interested): one row per account and post with the time it was marked.
 * The page size and the keyset cursor, shared so both lists page the same way. Pure; the DAL half
 * is `marked-posts.data.ts`.
 */

/** Posts per page of a marked list. */
export const MARKED_PAGE_SIZE = 20;

/** Where a marked list stands: the last row shown, by when it was marked and its key. */
const markedCursorSchema = z.object({ at: z.iso.datetime(), author: z.string().max(16), permlink: z.string().max(256) });
export type MarkedCursor = z.infer<typeof markedCursorSchema>;

/** Longest marked-list cursor accepted. */
export const MARKED_CURSOR_MAX_LENGTH = 512;

export const encodeMarkedCursor = (cursor: MarkedCursor) => toBase64Url(JSON.stringify(cursor));

export function decodeMarkedCursor(value: string | null | undefined): MarkedCursor | null {
  if (!value || value.length > MARKED_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = markedCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Which of `targets` are among the `marked` rows, keyed `author/permlink` (the viewer-state batch's answer). */
export function markedStatesOf(targets: readonly ContentTarget[], marked: readonly ContentTarget[]): Record<string, boolean> {
  const known = new Set(marked.map(({ author, permlink }) => contentKey(author, permlink)));
  return Object.fromEntries(targets.map(({ author, permlink }) => [contentKey(author, permlink), known.has(contentKey(author, permlink))]));
}

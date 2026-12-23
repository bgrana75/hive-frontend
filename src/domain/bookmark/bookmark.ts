import { z } from "zod";

import { contentTargetSchema } from "@/domain/content/content";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";

/**
 * Saved posts (the Save button on cards and post pages): private, off-chain, one row per account
 * and post, shown only to that account on the Saved page, and a strong interest signal for its
 * For-you feed (+4, docs/RECOMMENDER.md §2). Pure; the DAL is `bookmark.data.ts`, the toggle's
 * Server Action `bookmark.actions.ts`.
 */

/** Saved posts per page of the Saved page. */
export const SAVED_PAGE_SIZE = 20;

export const bookmarkInputSchema = contentTargetSchema.extend({ saved: z.boolean() });
export type BookmarkInput = z.infer<typeof bookmarkInputSchema>;

/** Where the Saved page stands: the last bookmark shown (newest first). */
const savedCursorSchema = z.object({ savedAt: z.iso.datetime(), author: z.string().max(16), permlink: z.string().max(256) });
export type SavedCursor = z.infer<typeof savedCursorSchema>;

/** Longest Saved cursor accepted. */
const SAVED_CURSOR_MAX_LENGTH = 512;

export const encodeSavedCursor = (cursor: SavedCursor) => toBase64Url(JSON.stringify(cursor));

export function decodeSavedCursor(value: string | null | undefined): SavedCursor | null {
  if (!value || value.length > SAVED_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = savedCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

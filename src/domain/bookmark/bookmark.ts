import { z } from "zod";

import { contentTargetSchema } from "@/domain/content/content";

/**
 * Saved posts (the Save button on cards and post pages): private, off-chain, one row per account
 * and post, shown only to that account on the Saved page, and a strong interest signal for its
 * For-you feed (+4, docs/RECOMMENDER.md §2). Pure; the DAL is `bookmark.data.ts`, the toggle's
 * Server Action `bookmark.actions.ts`; the Saved page pages like every marked list
 * (src/domain/post/marked-posts.ts).
 */

export const bookmarkInputSchema = contentTargetSchema.extend({ saved: z.boolean() });
export type BookmarkInput = z.infer<typeof bookmarkInputSchema>;

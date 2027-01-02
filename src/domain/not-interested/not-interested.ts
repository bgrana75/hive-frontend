import { z } from "zod";

import { contentTargetSchema } from "@/domain/content/content";

/**
 * "Not interested" (a post's menu, docs/RECOMMENDER.md §2 and "Not interested"): the reader says a
 * post is not for them. Private and off-chain: one row per account and post in our database, never
 * on the chain, never shown to anyone else. Effects:
 * - the post is hidden from the reader's feeds at once (the card hides itself once the viewer batch
 *   or the press says so) and For you leaves it out (`ForYouExclusion` "not-interested");
 * - a negative interest signal (PROFILE.weights.notInterested, −5) on the post's author, community,
 *   tags and words, decaying like every signal; it never changes the profile's signal count;
 * - undo (the toast, the menu item, the Not interested page) deletes the row, and clearing the
 *   reading history deletes them all.
 * Pure; the DAL is `not-interested.data.ts`, the Server Actions `not-interested.actions.ts`; the page
 * pages like every marked list (src/domain/post/marked-posts.ts).
 */

export const notInterestedInputSchema = contentTargetSchema.extend({ notInterested: z.boolean() });
export type NotInterestedInput = z.infer<typeof notInterestedInputSchema>;

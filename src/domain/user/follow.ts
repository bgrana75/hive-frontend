import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { postingCustomJson, type CustomJsonOperation } from "@/lib/hive-operations";

/**
 * Following people: the standard Hive `follow` custom_json, so every front-end and hivemind see it.
 * Pure; the one builder for both signing routes. Mute (`what: ["ignore"]`) is the same operation
 * with another `what` and slots in here when it is built; blacklists are not offered.
 */

/** The custom_json id hivemind reads follows (and reblogs) from. */
export const FOLLOW_CUSTOM_ID = "follow";

/** Following or unfollowing an account from outside (an action input). */
export const followInputSchema = z.object({
  following: z.string().refine(isAccountName),
  follow: z.boolean(),
});
export type FollowInput = z.infer<typeof followInputSchema>;

/**
 * `["follow", { follower, following, what: ["blog"] }]` to follow, `what: []` to unfollow, exactly
 * as real operations on chain (verified in HafSQL, docs/HAFSQL_NOTES.md §2).
 */
export function followOperation(follower: string, { following, follow }: FollowInput): CustomJsonOperation {
  return postingCustomJson(follower, FOLLOW_CUSTOM_ID, JSON.stringify(["follow", { follower, following, what: follow ? ["blog"] : [] }]));
}

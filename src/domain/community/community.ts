import { z } from "zod";

import { routes } from "@/config/routes";
import { communityOf } from "@/domain/content/content";
import { avatarUrl } from "@/domain/media/media";
import { postingCustomJson, type CustomJsonOperation } from "@/lib/hive-operations";

/** Communities: the DTOs components receive. Pure; the DAL is `community.data.ts`. */

/** A community as a post card or a link shows it. */
export interface CommunityRef {
  /** hive-NNNNNN */
  name: string;
  /** Display title; the name when the community has none (or is not mirrored yet). */
  title: string;
  url: string;
  /** Proxied picture of the community account. */
  avatarUrl: string;
}

/** A community in a list (sidebar, directory). */
export interface CommunitySummary extends CommunityRef {
  subscribers: number;
}

/** The ONE place a community name (and its title, when known) becomes a CommunityRef. */
export function toCommunityRef(name: string, title: string | null): CommunityRef {
  const trimmed = title?.trim() ?? "";
  return { name, title: trimmed === "" ? name : trimmed, url: routes.community(name), avatarUrl: avatarUrl(name) };
}

/** A community as its "about" box shows it (post page sidebar, later the community page). */
export interface CommunityDetail extends CommunitySummary {
  /** The one-line description; empty when the community has none. */
  about: string;
  /** Authors active recently, as hivemind counts them. */
  activeAuthors: number;
}

/** Communities in the "Popular communities" sidebar box. */
export const POPULAR_COMMUNITIES_LIMIT = 6;

// ---------------------------------------------------------------------------------------------
// Joining (the standard hivemind `community` custom_json, so every Hive front-end sees it)

/** The custom_json id hivemind reads community actions from. */
export const COMMUNITY_CUSTOM_ID = "community";

/** Joining or leaving a community from outside (an action input). */
export const communityMembershipInputSchema = z.object({
  community: z.string().refine((name) => communityOf(name) !== null),
  subscribe: z.boolean(),
});
export type CommunityMembershipInput = z.infer<typeof communityMembershipInputSchema>;

/**
 * `["subscribe", { community }]` or `["unsubscribe", { community }]` under id `community`, exactly
 * as hivemind parses it (checked against real operations in HafSQL, docs/HAFSQL_NOTES.md §3).
 * The one builder for both signing routes.
 */
export function communityMembershipOperation(account: string, { community, subscribe }: CommunityMembershipInput): CustomJsonOperation {
  return postingCustomJson(account, COMMUNITY_CUSTOM_ID, JSON.stringify([subscribe ? "subscribe" : "unsubscribe", { community }]));
}

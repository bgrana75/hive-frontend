import { z } from "zod";

import { routes } from "@/config/routes";
import { communityOf } from "@/domain/content/content";
import { avatarUrl } from "@/domain/media/media";
import type { UserRef } from "@/domain/user/user";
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

/** A community as its "about" box shows it (post page sidebar), and as a directory row. */
export interface CommunityDetail extends CommunitySummary {
  /** The one-line description; empty when the community has none. */
  about: string;
  /** Authors active recently, as hivemind counts them. */
  activeAuthors: number;
}

/** Communities in the "Popular communities" sidebar box. */
export const POPULAR_COMMUNITIES_LIMIT = 6;

// ---------------------------------------------------------------------------------------------
// The community page

/** The roles a community's team shows, highest first (hivemind role ids 8, 6, 4). */
export const TEAM_ROLES = ["owner", "admin", "mod"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const isTeamRole = (value: unknown): value is TeamRole =>
  typeof value === "string" && (TEAM_ROLES as readonly string[]).includes(value);

/** A member of a community's team: owner, admin or moderator, with their flair in it. */
export interface TeamMember {
  user: UserRef;
  role: TeamRole;
  /** The flair the community gave them; null when none. */
  title: string | null;
}

/** Most team members a community page lists (a few communities name dozens). */
export const MAX_TEAM_MEMBERS = 30;
/** Most pinned posts a community feed shows at its top. */
export const MAX_PINNED_POSTS = 5;

/**
 * What the community page shows about a community from our mirror: the header and the "About"
 * box. Rules, team and pinned posts are `CommunityExtras`, read from hivemind and streamed in
 * after it, so the page never waits on HafSQL for what the mirror has.
 */
export interface CommunityProfile extends CommunityDetail {
  /** The long description as sanitised HTML (the one content renderer); empty when none. */
  descriptionHtml: string;
  /** Two-letter language code the community declares; null when none. */
  lang: string | null;
  /** ISO 8601. */
  createdAt: string;
}

/** What the mirror does not hold about a community: its rules, team and pinned posts (hivemind). */
export interface CommunityExtras {
  /** The rules (hivemind's `flag_text`), one per line, numbering removed; empty when none. */
  rules: string[];
  /** Owner, admins and moderators, highest role first. */
  team: TeamMember[];
  /** Newest pin first. */
  pinned: { author: string; permlink: string }[];
}

/** "1. Be kind" / "- Be kind" / "Be kind": a rule line without its list marker. */
const RULE_MARKER = /^\s*(?:\d+[.)]|[-*•])\s+/;

/**
 * The ONE place hivemind's `flag_text` becomes rules: one rule per non-empty line, with a leading
 * number or bullet removed (the page numbers them itself).
 */
export function communityRules(flagText: string | null): string[] {
  if (!flagText) return [];
  return flagText
    .split(/\r?\n/)
    .map((line) => line.replace(RULE_MARKER, "").trim())
    .filter((line) => line !== "");
}

// ---------------------------------------------------------------------------------------------
// An account's communities (its profile's Communities tab)

/** A community an account subscribes to, with the account's team role in it (none for most). */
export interface AccountCommunity extends CommunityDetail {
  role: TeamRole | null;
}

/** Most subscriptions a profile lists (the same bound as the viewer's own "Your communities"). */
export const MAX_ACCOUNT_COMMUNITIES = 200;

/** A subscription as hivemind stores it, with the account's role in that community when it has one. */
export interface Subscription {
  community: string;
  /** hivemind's role name (`owner`, `admin`, `mod`, `member`, `muted` …), or null. */
  role: string | null;
}

/** `[community, title, role, label]` rows of `bridge.list_all_subscriptions`. */
export const bridgeSubscriptionsSchema = z.array(z.tuple([z.string(), z.string(), z.string(), z.string()]).rest(z.unknown()));

/** The ONE mapping of `bridge.list_all_subscriptions` rows (server fallback and the reader's browser): first `limit`, in the bridge's order. */
export const subscriptionsOfBridge = (rows: z.infer<typeof bridgeSubscriptionsSchema>, limit: number): Subscription[] =>
  rows.slice(0, limit).map(([community, , role]) => ({ community, role: role === "guest" ? null : role }));

/**
 * The ONE place subscriptions become a profile's community rows: the mirror's details where it has
 * them (else the name alone), with the account's team role.
 */
export function accountCommunitiesOf(subscriptions: readonly Subscription[], details: readonly CommunityDetail[]): AccountCommunity[] {
  const byName = new Map(details.map((detail) => [detail.name, detail]));
  return subscriptions.map(({ community, role }) => ({
    ...(byName.get(community) ?? { ...toCommunityRef(community, null), subscribers: 0, about: "", activeAuthors: 0 }),
    role: isTeamRole(role) ? role : null,
  }));
}

// ---------------------------------------------------------------------------------------------
// The directory

/** Communities per directory page. */
export const DIRECTORY_PAGE_SIZE = 25;
/** Longest name filter accepted. */
export const DIRECTORY_QUERY_MAX_LENGTH = 60;

/**
 * Communities by title, A to Z (case and accents ignored), then by name: the order of the viewer's
 * joined communities in the "Post to" picker.
 */
export function sortCommunitiesByTitle<T extends CommunityRef>(communities: readonly T[]): T[] {
  return [...communities].sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Communities the post composer's "Post to" picker lists per query (the directory's read, first page). */
export const COMMUNITY_PICKER_LIMIT = 8;

/** One page of the communities directory. */
export interface CommunityDirectoryPage {
  communities: CommunityDetail[];
  /** 1-based. */
  page: number;
  hasNext: boolean;
}

/**
 * The name filter from an untrusted value (a search param): trimmed, bounded, without the LIKE
 * wildcards `%` and `\\` (so a filter is always a plain "contains"); empty = no filter.
 */
export function directoryQuery(value: unknown): string {
  return typeof value === "string" ? value.replace(/[%\\]/g, "").trim().slice(0, DIRECTORY_QUERY_MAX_LENGTH) : "";
}

/** The page number from an untrusted value: a whole number from 1, else 1. Bounded so offsets stay small. */
export function directoryPage(value: unknown): number {
  const page = typeof value === "string" && /^\d{1,4}$/.test(value) ? Number(value) : 1;
  return page >= 1 ? page : 1;
}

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

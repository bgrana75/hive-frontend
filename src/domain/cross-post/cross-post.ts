import { z } from "zod";

import {
  CROSS_POST_PAYOUT,
  CROSS_POST_TAG,
  crossPostBody,
  crossPostPermlink,
  MAX_CROSS_POST_MESSAGE_LENGTH,
  MAX_CROSS_POST_PERMLINK_LENGTH,
} from "@/config/cross-post";
import type { CommunityRef } from "@/domain/community/community";
import { contentTargetSchema } from "@/domain/content/content";
import { isAccountName, isCommunityName, isPermlink } from "@/domain/content/hive-identifiers";
import { postTitleSchema } from "@/domain/post/post-operation";
import type { UserRef } from "@/domain/user/user";
import type { CommentOperation, CommentOptionsOperation, PostingOperation } from "@/lib/hive-operations";

/**
 * Cross-posts: sharing a root post into a community, as a new root post there that points at the
 * original (the convention and its evidence: src/config/cross-post.ts). Pure; the checks against the
 * chain are `cross-post.data.ts`, the posting action is `crossPost` in SIGNING_BUILDERS.
 *
 * What a cross-post is here:
 * - only of a root post (not a reply or a snap), and never of another cross-post;
 * - into a community other than the original's, once per account and community (the derived
 *   permlink makes a second one an edit, which we refuse);
 * - of one's own post or someone else's (the convention allows both: about half the samples are own);
 * - with the payout declined, so votes on it pay nothing: readers see and act on the ORIGINAL (cards,
 *   the cross-post's page), and the cross-post only adds a "Cross-posted by" line.
 */

/**
 * A cross-post from outside (an action input): the original (`author`, `permlink`), its title as the
 * page showed it (the server checks it against the chain: the cross-post repeats it), the target
 * community, and an optional message (trimmed; at most MAX_CROSS_POST_MESSAGE_LENGTH characters).
 */
export const crossPostInputSchema = contentTargetSchema
  .extend({
    title: postTitleSchema.transform((title) => title.trim()),
    community: z.string().refine(isCommunityName),
    message: z.string().trim().max(MAX_CROSS_POST_MESSAGE_LENGTH),
  })
  .refine(({ permlink, community }) => crossPostPermlink(permlink, community).length <= MAX_CROSS_POST_PERMLINK_LENGTH, {
    message: "too-long",
    path: ["permlink"],
  });
export type CrossPostInput = z.infer<typeof crossPostInputSchema>;

/**
 * The cross-post's two operations, exactly as the convention writes them: the new root post in the
 * community, then its comment_options declining the payout. The one builder: the wallet path and the
 * server signer (SIGNING_BUILDERS) both use it, and the signer accepts only this shape.
 */
export function crossPostOperations(account: string, input: CrossPostInput, app: string): PostingOperation[] {
  const { author, permlink, title, community, message } = input;
  const ownPermlink = crossPostPermlink(permlink, community);
  const comment: CommentOperation = [
    "comment",
    {
      parent_author: "",
      parent_permlink: community,
      author: account,
      permlink: ownPermlink,
      title,
      body: crossPostBody({ author, permlink }, account, message),
      json_metadata: JSON.stringify({ app, tags: [CROSS_POST_TAG], original_author: author, original_permlink: permlink }),
    },
  ];
  const options: CommentOptionsOperation = ["comment_options", { author: account, permlink: ownPermlink, ...CROSS_POST_PAYOUT, extensions: [] }];
  return [comment, options];
}

/** The post a cross-post points at. */
export interface CrossPostOrigin {
  author: string;
  permlink: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** condenser's test (src/app/utils/CrossPosts.js): the body starts with the lead line naming the original. */
const CROSS_POST_LEAD = /^This is a cross post of \[@([a-z0-9.-]+)\/([a-z0-9._-]+)\]/;

/**
 * The original a post cross-posts, or null for an ordinary post. Recognises every app's cross-posts:
 * 1. json_metadata `original_author` and `original_permlink` (valid names) with the `cross-post` tag:
 *    ours, Ecency's and PeakD's;
 * 2. else the body's lead line "This is a cross post of [@author/permlink]…", which is what Hive.blog
 *    (condenser) reads, so a cross-post without the metadata keys is still one.
 * The original's existence is not checked here: readers look it up and fall back to the post itself.
 */
export function crossPostOf({ metadata, body }: { metadata: unknown; body: string }): CrossPostOrigin | null {
  if (isRecord(metadata)) {
    const { original_author: author, original_permlink: permlink, tags } = metadata;
    const tagged = Array.isArray(tags) && tags.includes(CROSS_POST_TAG);
    if (tagged && typeof author === "string" && typeof permlink === "string" && isAccountName(author) && isPermlink(permlink)) return { author, permlink };
  }
  const lead = CROSS_POST_LEAD.exec(body);
  if (lead && isAccountName(lead[1]) && isPermlink(lead[2])) return { author: lead[1], permlink: lead[2] };
  return null;
}

/** Why a cross-post cannot be made; the dialog shows each (messages `CrossPost.problems`). */
export type CrossPostProblem =
  /** The original is not on chain (or was deleted). */
  | "not-found"
  /** It is a reply or a snap, not a root post. */
  | "not-root"
  /** Our public rules hide it (muted, grey, hidden, NSFW): it is not spread further from here. */
  | "hidden"
  /** It is itself a cross-post: cross-post the original. */
  | "is-cross-post"
  /** The target is the community the post is already in. */
  | "same-community"
  /** The account already cross-posted it there (the derived permlink exists). */
  | "already-cross-posted"
  /** No such community. */
  | "community-not-found"
  /** The account is muted in the target community. */
  | "muted"
  /** The community takes posts from its members only (journal and council types), and the account is not one. */
  | "members-only"
  /** The original's title changed since the page was read: reload it. */
  | "changed"
  /** The chain could not be asked: try again. */
  | "unavailable";

/** What the server read about the original (the post page's DTO facts). */
export interface CrossPostOriginalFacts {
  /** False for a reply or a snap. */
  isRoot: boolean;
  hidden: boolean;
  isCrossPost: boolean;
  /** The original's community, or null when it is in none. */
  community: string | null;
  /** Its title as the cross-post repeats it. */
  title: string;
}

/** What the server read about the target community and the account there (hivemind). */
export interface CrossPostTargetFacts {
  /** hivemind's community type: 1 topic (anyone posts), 2 journal and 3 council (members post). */
  type: number;
  /** The account's role there: -2 muted, 0 guest, 2 member, 4 mod, 6 admin, 8 owner (null: none). */
  role: number | null;
}

/** hivemind's role ids (hive_roles.role_id). */
const MUTED_ROLE = -2;
const MEMBER_ROLE = 2;
/** hivemind's community type that lets anyone post. */
const OPEN_COMMUNITY_TYPE = 1;

/**
 * The ONE rule for whether `input` may be cross-posted, from what the server read (null = not found);
 * `exists` is whether the derived permlink is already on chain ("unknown" when it could not be
 * asked). The server applies it before signing and before the wallet signs (`checkCrossPost`); the
 * dialog mirrors the part it knows (`crossPostTargetProblem`).
 */
export function crossPostProblem(
  input: Pick<CrossPostInput, "community" | "title">,
  original: CrossPostOriginalFacts | null,
  target: CrossPostTargetFacts | null,
  exists: boolean | "unknown",
): CrossPostProblem | null {
  if (original === null) return "not-found";
  if (!original.isRoot) return "not-root";
  if (original.isCrossPost) return "is-cross-post";
  if (original.hidden) return "hidden";
  const sameTarget = crossPostTargetProblem(original.community, input.community);
  if (sameTarget) return sameTarget;
  // The title is the page's; a different one means the post was edited since: read it again.
  if (original.title !== input.title) return "changed";
  if (target === null) return "community-not-found";
  if (target.role === MUTED_ROLE) return "muted";
  if (target.type !== OPEN_COMMUNITY_TYPE && (target.role ?? 0) < MEMBER_ROLE) return "members-only";
  if (exists === "unknown") return "unavailable";
  return exists ? "already-cross-posted" : null;
}

/** What the dialog can tell before asking the server: not into the post's own community. */
export function crossPostTargetProblem(originalCommunity: string | null, target: string): "same-community" | null {
  return originalCommunity === target ? "same-community" : null;
}

/**
 * The "Cross-posted by" line on a card or page showing a cross-post: who cross-posted it, into which
 * community, when, and the cross-post's own address (the original is the card's content).
 */
export interface CrossPostHeader {
  by: UserRef;
  community: CommunityRef | null;
  /** ISO 8601. */
  createdAt: string;
  url: string;
}

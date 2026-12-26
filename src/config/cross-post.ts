/**
 * Cross-posts (sharing a root post into a community), in one place: the on-chain convention every
 * Hive front-end that offers it writes, and the ONE writer of each derived field. Pure constants and
 * functions, shared by the builder (src/domain/cross-post/cross-post.ts) and the server signer's
 * allow-list (src/server/signer), so both agree byte for byte.
 *
 * The convention, measured on HafSQL (root posts of 2026-10-05 to 2026-12-25: 389 cross-posts, all
 * from Ecency and PeakD bar one) and read in Ecency's source (ecency-vision
 * src/common/components/cross-post/index.tsx, `makeCommentOptions(…, "dp")`):
 * - a NEW root post by the cross-poster in the target community (category = `hive-NNN`);
 * - permlink = the original's permlink + "-" + the community (every sample);
 * - title = the original's title;
 * - body = "This is a cross post of [@author/permlink](link) by @account." and, when there is a
 *   message, "<br><br>" and the message (Hive.blog's condenser recognises a cross-post by exactly that
 *   lead: src/app/utils/CrossPosts.js);
 * - json_metadata = { app, tags: ["cross-post"], original_author, original_permlink } (Ecency's exact
 *   keys; PeakD adds `image: []`, a few Ecency builds add `format`);
 * - comment_options declining the payout: max 0.000 HBD, 100 % HBD, votes allowed, curation off, no
 *   beneficiaries (171 of 171 samples, own posts and others' alike). A cross-post never earns: the
 *   original keeps every vote's reward.
 */

/** The one metadata tag of a cross-post (never the community: the category names it). */
export const CROSS_POST_TAG = "cross-post";

/** Between the lead line and the cross-poster's message (Ecency and PeakD write it so). */
export const CROSS_POST_MESSAGE_SEPARATOR = "<br><br>";

/** Longest message, in characters (Ecency allows 200; a short note, never a second post). */
export const MAX_CROSS_POST_MESSAGE_LENGTH = 500;
/** The same limit in UTF-8 bytes, for the signer (4 bytes per character at most). */
export const MAX_CROSS_POST_MESSAGE_BYTES = MAX_CROSS_POST_MESSAGE_LENGTH * 4;

/** Hive's longest permlink: the derived one must fit (the original's permlink + "-" + the community). */
export const MAX_CROSS_POST_PERMLINK_LENGTH = 256;

/** The payout options every cross-post carries: declined (comment_options, besides author and permlink). */
export const CROSS_POST_PAYOUT = {
  max_accepted_payout: "0.000 HBD",
  percent_hbd: 10_000,
  allow_votes: true,
  allow_curation_rewards: false,
} as const;

/** A cross-post's permlink: the original's, then "-" and the target community. */
export const crossPostPermlink = (originalPermlink: string, community: string) => `${originalPermlink}-${community}`;

/** The body's lead line, naming the original and who cross-posted it (Ecency's relative link form). */
export const crossPostLead = (original: { author: string; permlink: string }, account: string) =>
  `This is a cross post of [@${original.author}/${original.permlink}](/@${original.author}/${original.permlink}) by @${account}.`;

/** A cross-post's whole body: the lead, then the message when there is one (already trimmed). */
export const crossPostBody = (original: { author: string; permlink: string }, account: string, message: string) =>
  message === "" ? crossPostLead(original, account) : `${crossPostLead(original, account)}${CROSS_POST_MESSAGE_SEPARATOR}${message}`;

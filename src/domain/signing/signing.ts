import { z } from "zod";

import { SITE } from "@/config/site";
import { commentInputSchema, deleteCommentInputSchema, deleteCommentOperation, replyOperation } from "@/domain/comment/comment-operation";
import { crossPostInputSchema, crossPostOperations } from "@/domain/cross-post/cross-post";
import { communityMembershipInputSchema, communityMembershipOperation } from "@/domain/community/community";
import { likeIntentsSchema, likeOperations } from "@/domain/like/like";
import type { VideoUploadMode } from "@/domain/media/video-upload";
import { postInputSchema, postOperations } from "@/domain/post/post-operation";
import type { RateLimitBucket } from "@/domain/rate-limit/rate-limit";
import { reblogInputSchema, reblogOperation } from "@/domain/reblog/reblog";
import { snapInputSchema, snapOperations } from "@/domain/snap/snap";
import { followInputSchema, followOperation } from "@/domain/user/follow";
import { profileUpdateInputSchema, profileUpdateOperation } from "@/domain/user/profile-edit";
import { voteInputSchema, voteOperation } from "@/domain/vote/vote";
import { claimRewardsInputSchema, claimRewardsOperation } from "@/domain/wallet/wallet-operation";
import type { ChainRule } from "@/lib/hive-errors";
import type { PostingOperation } from "@/lib/hive-operations";

/**
 * The registry of posting-level actions (docs/AUTH.md §4): one entry per action the app offers,
 * with the input it accepts and the ONE builder of its operations. Pure, shared by both routes:
 * - the browser builds the operations for the user's wallet with `build` (posting.chain.ts);
 * - the server signer builds them with the same `build`, from the same validated input, for the
 *   session's account (signing.data.ts). The server never signs an operation the browser supplies.
 * So the wallet and the server send byte-identical operations.
 *
 * Adding an action: its input schema and builder in the entity's pure module, an entry here (with
 * its rate limits, rate-limit.ts), the operation's shape in the signer's own allow-list
 * (src/server/signer/signer.ts), and, if it changes what the user sees before the chain does, an
 * entry in the after-broadcast effects (after-broadcast.data.ts). The UI calls
 * `submitPostingAction(session, action, input)`.
 */
interface SigningBuilder<Schema extends z.ZodType> {
  input: Schema;
  build(account: string, input: z.infer<Schema>): PostingOperation[];
  /** Per-account limits on what the server signs for this action, checked with the shared ones (rate-limit.ts). */
  limits: readonly RateLimitBucket[];
  /** Limit on recording what the user's own wallet broadcast (the wallet route's after-broadcast effects). */
  recordLimit: RateLimitBucket;
  /**
   * The kind of 3Speak upload a NEW post of this action may carry (its input's `video`): the server
   * signs it only for an asset it issued a token of this kind for to the session's account, and then
   * with the mandatory reward split (signing.data.ts, docs/AUTH.md §9 "Video uploads").
   */
  video?: VideoUploadMode;
  /**
   * The action publishes a NEW root post: the gateway may then accept, after it, the author's own
   * reblog of it (a community post shown on the author's blog; `SigningContext.newRootPost`).
   */
  newRootPost?: true;
}

const builder = <Schema extends z.ZodType>(definition: SigningBuilder<Schema>) => definition;

export const SIGNING_BUILDERS = {
  /** A batch of likes and unlikes (LIKES_SPEC §2), one transaction. */
  like: builder({
    input: z.object({ intents: likeIntentsSchema }),
    build: (account, { intents }) => likeOperations(account, intents, SITE.hiveApp),
    limits: [],
    recordLimit: "likeRecord",
  }),
  /** An upvote, downvote or vote removal (weight 0). */
  vote: builder({
    input: voteInputSchema,
    build: (account, input) => [voteOperation(account, input)],
    limits: ["voteMinute", "voteDay"],
    recordLimit: "postingRecord",
  }),
  /** A reply to a post or comment, or an edit of the user's own reply. */
  comment: builder({
    input: commentInputSchema,
    build: (account, input) => [replyOperation(account, input, SITE.hiveApp)],
    limits: ["commentMinute", "commentDay"],
    recordLimit: "postingRecord",
  }),
  /**
   * A new snap: a reply to a microblog container post (src/domain/snap/snap.ts). Same limits as
   * comments. With a 3Speak Short, also its reward split (comment_options).
   */
  snap: builder({
    input: snapInputSchema,
    build: (account, input) => snapOperations(account, input, SITE.hiveApp),
    limits: ["commentMinute", "commentDay"],
    recordLimit: "postingRecord",
    video: "short",
  }),
  /**
   * A new root post (default rewards; with a 3Speak upload, also its reward split; into a community
   * with `showOnBlog`, also the author's own reblog of it). Its own limits mirror the chain's one root
   * post per 5 minutes, plus a daily cap.
   */
  post: builder({
    input: postInputSchema.refine(({ mode }) => mode === "create"),
    build: (account, input) => postOperations(account, input, SITE.hiveApp),
    limits: ["postFiveMinutes", "postDay"],
    recordLimit: "postingRecord",
    video: "long",
    newRootPost: true,
  }),
  /**
   * An edit of the user's own root post (same permlink and category); counted with comments and
   * their edits. A video post's edit keeps its `video` block and never re-sends the reward split.
   */
  editPost: builder({
    input: postInputSchema.refine(({ mode }) => mode === "edit"),
    build: (account, input) => postOperations(account, input, SITE.hiveApp),
    limits: ["commentMinute", "commentDay"],
    recordLimit: "postingRecord",
  }),
  /** Deleting the user's own comment. */
  deleteComment: builder({
    input: deleteCommentInputSchema,
    build: (account, input) => [deleteCommentOperation(account, input)],
    limits: ["deleteCommentMinute"],
    recordLimit: "postingRecord",
  }),
  /** Following or unfollowing an account (custom_json `follow`). */
  follow: builder({
    input: followInputSchema,
    build: (account, input) => [followOperation(account, input)],
    limits: ["socialMinute", "socialDay"],
    recordLimit: "postingRecord",
  }),
  /**
   * Reblogging a post or undoing it (custom_json `follow`, `["reblog", …]`, src/domain/reblog). Its
   * own limits: a reblog puts the post in every follower's feed, so a stolen session's spam is capped
   * lower than follows.
   */
  reblog: builder({
    input: reblogInputSchema,
    build: (account, input) => [reblogOperation(account, input)],
    limits: ["reblogMinute", "reblogDay"],
    recordLimit: "postingRecord",
  }),
  /**
   * Cross-posting a root post into another community (src/domain/cross-post): a new root post there
   * plus its declined payout (comment_options), the one convention every Hive front-end writes. The
   * server signs it only after its own checks (`crossPostContext`, signing.data.ts) and only in the
   * signer's exact cross-post form. Limits: the chain's root-post interval (shared with new posts)
   * and its own low caps.
   */
  crossPost: builder({
    input: crossPostInputSchema,
    build: (account, input) => crossPostOperations(account, input, SITE.hiveApp),
    limits: ["postFiveMinutes", "crossPostHour", "crossPostDay"],
    recordLimit: "postingRecord",
  }),
  /** Joining or leaving a community (custom_json `community`). */
  community: builder({
    input: communityMembershipInputSchema,
    build: (account, input) => [communityMembershipOperation(account, input)],
    limits: ["socialMinute", "socialDay"],
    recordLimit: "postingRecord",
  }),
  /**
   * Claiming the account's own unclaimed rewards (claim_reward_balance). The only wallet action in
   * the registry: posting authority suffices on chain and nothing leaves the account. Transfers,
   * power, delegation and savings need the active key and are never here (docs/AUTH.md §9).
   */
  claimRewards: builder({
    input: claimRewardsInputSchema,
    build: (account, input) => [claimRewardsOperation(account, input)],
    limits: ["claimRewardsHour", "claimRewardsDay"],
    recordLimit: "postingRecord",
  }),
  /**
   * Editing the user's own profile: `account_update2` changing only `posting_json_metadata`, merged
   * into the current value the browser read from the chain right before sending (profile-edit.ts).
   * Posting authority suffices on chain for exactly this shape; keys, authorities and the older
   * `json_metadata` need the active key and are never touched.
   */
  updateProfile: builder({
    input: profileUpdateInputSchema,
    build: (account, input) => [profileUpdateOperation(account, input)],
    limits: ["profileUpdateHour", "profileUpdateDay"],
    recordLimit: "postingRecord",
  }),
} as const;

export type SigningAction = keyof typeof SIGNING_BUILDERS;
export type SigningInput<Action extends SigningAction> = z.infer<(typeof SIGNING_BUILDERS)[Action]["input"]>;

export const SIGNING_ACTIONS = Object.keys(SIGNING_BUILDERS) as SigningAction[];
export const isSigningAction = (value: unknown): value is SigningAction =>
  typeof value === "string" && Object.hasOwn(SIGNING_BUILDERS, value);

/** The registry entry of `action`, typed for code that handles every action alike. */
export const signingBuilder = (action: SigningAction): SigningBuilder<z.ZodType> => SIGNING_BUILDERS[action];

/** The operations of `action` for `account`, or null when the input is not valid for it. Both routes call this. */
export function buildPostingOperations(account: string, action: SigningAction, input: unknown): PostingOperation[] | null {
  const definition = signingBuilder(action);
  const parsed = definition.input.safeParse(input);
  return parsed.success ? definition.build(account, parsed.data) : null;
}

/**
 * Why the server did not sign, as stable codes the browser maps to messages (src/chain/errors.ts):
 * - `not-linked`: not a Google session with a linked Hive account;
 * - `server-signing-off`: the kill switch is on, or the app account's key is not configured;
 * - `authority-missing`: the app account is not in the account's posting authority now;
 * - `rate-limited`, `invalid-input`;
 * - `rc-exhausted`: the account has too few Resource Credits;
 * - a chain rule (`too-soon`, `vote-unchanged`, `vote-changes-exhausted`, `payout-lockout`, `cannot-delete`);
 * - `failed`: the chain refused for another reason; `unavailable`: no node answered.
 */
export type SigningError =
  | "not-linked"
  | "server-signing-off"
  | "authority-missing"
  | "rate-limited"
  | "invalid-input"
  | "rc-exhausted"
  | ChainRule
  | "failed"
  | "unavailable";

export type SigningResult = { ok: true; txId: string } | { ok: false; error: SigningError };

/** Audit outcomes (signing_audit.outcome). */
export type SigningOutcome = "started" | "broadcast" | "refused" | "failed";

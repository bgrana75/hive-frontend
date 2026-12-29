import "server-only";

import { crossPostPermlink } from "@/config/cross-post";
import { invalidateCommentThreads } from "@/domain/comment/comment.data";
import { contentKey } from "@/domain/content/content";
import { markOwnContentDeleted } from "@/domain/content/content.data";
import { forgetExistence } from "@/domain/existence/existence.data";
import { invalidateFollowedAccounts } from "@/domain/feed/following.data";
import { recordVideoPublished } from "@/domain/media/video-upload.data";
import { invalidatePost } from "@/domain/post/post.data";
import { invalidateSnap } from "@/domain/snap/snap.data";
import { invalidateUserProfile } from "@/domain/user/profile-edit.data";
import { recordInterestSignal, removeInterestSignal } from "@/domain/interest-profile/interest-profile.data";
import { recordPendingLikes } from "@/domain/like/like-viewer.data";
import { invalidateRebloggers } from "@/domain/reblog/rebloggers.data";
import { recordPendingAction } from "@/domain/viewer/pending-action.data";
import { voteTargetKey } from "@/domain/viewer/viewer";
import { invalidateVotePower, invalidateVoters } from "@/domain/vote/vote.data";
import { invalidateWallet } from "@/domain/wallet/wallet.data";

import type { SigningAction, SigningInput } from "./signing";

/**
 * What our server does after a posting action left for the chain, the same for both routes (the
 * server signer's own broadcast, or the user's wallet reporting one): the user's pending state, so
 * their own view is right before the chain and HafSQL catch up; cache invalidation; and the
 * recommender's interest signals (never for votes, CLAUDE.md §6). `account` is the session's.
 * Server Actions only (cache invalidation).
 */
type Effect<Action extends SigningAction> = (account: string, input: SigningInput<Action>, txId: string | null) => Promise<void>;

const EFFECTS: { [Action in SigningAction]: Effect<Action> } = {
  like: (account, { intents }, txId) => recordPendingLikes(account, intents, txId),
  vote: async (account, { author, permlink, weight }, txId) => {
    // The voters list re-reads on its next opening (HafSQL has the vote a few blocks later).
    invalidateVoters(author, permlink);
    await recordPendingAction(account, "vote", voteTargetKey(author, permlink), weight, txId);
  },
  comment: async (account, { mode, parentAuthor, parentPermlink, root }) => {
    invalidateCommentThreads([root, { author: parentAuthor, permlink: parentPermlink }]);
    if (mode === "create") await recordInterestSignal(account, "comment", contentKey(root.author, root.permlink));
  },
  // A new snap reaches the timeline through the light ingest pass (≤ 30 s); the author's own
  // timeline shows it at once meanwhile (SnapComposeProvider). Nothing to invalidate before that.
  // A Short's upload is queued for the bridge to 3Speak (video-upload.data.ts).
  snap: async (account, { permlink, video }) => {
    if (video) await recordVideoPublished(account, video.asset, permlink, "short");
  },
  // A post's page and the feeds are refreshed once HafSQL has it: the author's pending view asks
  // (checkPostPublished, src/domain/post/post-publish.data.ts). A video's upload is queued for the bridge.
  post: async (account, { permlink, video }) => {
    if (video) await recordVideoPublished(account, video.asset, permlink, "long");
  },
  editPost: async () => {},
  // A reply leaves its thread. A root post or a snap also leaves the mirror's feeds and its page
  // at once (the refresh pass re-reads the flag from HafSQL); the proxy forgets it existed.
  deleteComment: async (account, { permlink, root }) => {
    invalidateCommentThreads([root, { author: account, permlink }]);
    const mirrored = await markOwnContentDeleted(account, permlink);
    const rootPost = mirrored === "POST" || (root.author === account && root.permlink === permlink);
    if (mirrored === null && !rootPost) return;
    forgetExistence({ kind: "post", author: account, permlink });
    if (mirrored === "SNAP") invalidateSnap(account, permlink);
    else invalidatePost(account, permlink, "now");
  },
  follow: async (account, { following, follow }, txId) => {
    await recordPendingAction(account, "follow", following, follow ? 1 : 0, txId);
    invalidateFollowedAccounts(account);
    await (follow ? recordInterestSignal(account, "follow", following) : removeInterestSignal(account, "follow", following));
  },
  // The button stays right until hivemind has it (pending); who reblogged is read again at its next
  // opening. The interest signal comes from our reblog index, which marks the profile when it
  // indexes the operation (reblog.data.ts), so reblogs made on other front-ends count too.
  reblog: async (account, { author, permlink, reblog }, txId) => {
    await recordPendingAction(account, "reblog", contentKey(author, permlink), reblog ? 1 : 0, txId);
    invalidateRebloggers(author, permlink);
  },
  // The cross-post reaches the community's feed through the light ingest pass (≤ 30 s); its address
  // must not stay remembered as missing by the proxy meanwhile.
  crossPost: async (account, { permlink, community }) => {
    forgetExistence({ kind: "post", author: account, permlink: crossPostPermlink(permlink, community) });
  },
  community: async (account, { community, subscribe }, txId) => {
    await recordPendingAction(account, "community", community, subscribe ? 1 : 0, txId);
    await (subscribe ? recordInterestSignal(account, "community", community) : removeInterestSignal(account, "community", community));
  },
  // The wallet page re-reads the balances (the chain has them in the next block).
  claimRewards: async (account) => invalidateWallet(account),
  // The header re-reads at once; Hive's database has the new profile a few blocks later, and the
  // editor asks until it does (syncUpdatedProfile), then the header is expired again.
  updateProfile: async (account) => invalidateUserProfile(account),
};

/**
 * Runs `action`'s effects for a validated input. Every posting action spends Resource Credits (a
 * vote also voting mana), so the account's manabars are read fresh next time (the header's bars).
 */
export function afterBroadcast<Action extends SigningAction>(account: string, action: Action, input: SigningInput<Action>, txId: string | null): Promise<void> {
  invalidateVotePower(account);
  return (EFFECTS[action] as Effect<Action>)(account, input, txId);
}

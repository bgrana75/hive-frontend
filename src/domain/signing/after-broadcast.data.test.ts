import { beforeEach, describe, expect, it, vi } from "vitest";

/** The effects after a posting action, the same for both routes. Votes never become an interest signal. */

const m = vi.hoisted(() => ({
  pendingLikes: vi.fn(),
  pending: vi.fn(),
  signal: vi.fn(),
  unsignal: vi.fn(),
  invalidate: vi.fn(),
  invalidateFollowing: vi.fn(),
  invalidateVoters: vi.fn(),
  invalidateVotePower: vi.fn(),
  invalidateWallet: vi.fn(),
  invalidateProfile: vi.fn(),
  markDeleted: vi.fn(),
  forgetExistence: vi.fn(),
  invalidatePost: vi.fn(),
  invalidateSnap: vi.fn(),
  invalidateRebloggers: vi.fn(),
  videoPublished: vi.fn(),
}));
vi.mock("@/domain/like/like-viewer.data", () => ({ recordPendingLikes: m.pendingLikes }));
vi.mock("@/domain/viewer/pending-action.data", () => ({ recordPendingAction: m.pending }));
vi.mock("@/domain/interest-profile/interest-profile.data", () => ({ recordInterestSignal: m.signal, removeInterestSignal: m.unsignal }));
vi.mock("@/domain/comment/comment.data", () => ({ invalidateCommentThreads: m.invalidate }));
vi.mock("@/domain/feed/following.data", () => ({ invalidateFollowedAccounts: m.invalidateFollowing }));
vi.mock("@/domain/vote/vote.data", () => ({ invalidateVoters: m.invalidateVoters, invalidateVotePower: m.invalidateVotePower }));
vi.mock("@/domain/wallet/wallet.data", () => ({ invalidateWallet: m.invalidateWallet }));
vi.mock("@/domain/user/profile-edit.data", () => ({ invalidateUserProfile: m.invalidateProfile }));
vi.mock("@/domain/content/content.data", () => ({ markOwnContentDeleted: m.markDeleted }));
vi.mock("@/domain/existence/existence.data", () => ({ forgetExistence: m.forgetExistence }));
vi.mock("@/domain/post/post.data", () => ({ invalidatePost: m.invalidatePost }));
vi.mock("@/domain/snap/snap.data", () => ({ invalidateSnap: m.invalidateSnap }));
vi.mock("@/domain/reblog/rebloggers.data", () => ({ invalidateRebloggers: m.invalidateRebloggers }));
vi.mock("@/domain/media/video-upload.data", () => ({ recordVideoPublished: m.videoPublished }));

const { afterBroadcast } = await import("./after-broadcast.data");

const TX = "a".repeat(40);
const root = { author: "bob", permlink: "post" };

beforeEach(() => {
  vi.clearAllMocks();
  m.markDeleted.mockResolvedValue(null);
});

describe("afterBroadcast", () => {
  it("every action expires the actor's own manabars (each spends RC), never another account's", async () => {
    await afterBroadcast("alice", "follow", { following: "bob", follow: true }, TX);
    await afterBroadcast("alice", "vote", { author: "bob", permlink: "post", weight: 10_000 }, TX);
    expect(m.invalidateVotePower.mock.calls).toEqual([["alice"], ["alice"]]);
  });

  it("snap and post with a 3Speak upload queue its bridge under the post's permlink; without one, nothing", async () => {
    const video = { asset: "abc123", thumbnail: null, duration: null };
    await afterBroadcast("alice", "snap", { container: "peak.snaps", containerPermlink: "c", permlink: "re-peak-snaps-x", body: "", video }, TX);
    await afterBroadcast("alice", "post", { mode: "create", permlink: "my-post", title: "T", body: "", tags: [], community: null, category: "travel", video }, TX);
    expect(m.videoPublished.mock.calls).toEqual([
      ["alice", "abc123", "re-peak-snaps-x", "short"],
      ["alice", "abc123", "my-post", "long"],
    ]);
    m.videoPublished.mockClear();
    await afterBroadcast("alice", "snap", { container: "peak.snaps", containerPermlink: "c", permlink: "re-peak-snaps-y", body: "Hi" }, TX);
    expect(m.videoPublished).not.toHaveBeenCalled();
  });

  it("claimRewards: the claimer's own cached wallet is expired, nothing else", async () => {
    await afterBroadcast("alice", "claimRewards", { rewardHive: "0.000 HIVE", rewardHbd: "1.204 HBD", rewardVests: "5811.402215 VESTS" }, TX);
    expect(m.invalidateWallet).toHaveBeenCalledWith("alice");
    expect(m.signal).not.toHaveBeenCalled();
    expect(m.pending).not.toHaveBeenCalled();
  });

  it("updateProfile: the account's own cached profile is expired, nothing else", async () => {
    const fields = { name: "Alice", about: "", location: "", website: "", profileImage: "", coverImage: "" };
    await afterBroadcast("alice", "updateProfile", { fields, base: "", reset: false }, TX);
    expect(m.invalidateProfile).toHaveBeenCalledWith("alice");
    expect(m.signal).not.toHaveBeenCalled();
    expect(m.pending).not.toHaveBeenCalled();
  });

  it("vote: a pending vote for the viewer's own view, the item's voters list expired, and no interest signal", async () => {
    await afterBroadcast("alice", "vote", { author: "bob", permlink: "post", weight: 5000 }, TX);
    expect(m.pending).toHaveBeenCalledWith("alice", "vote", "bob/post", 5000, TX);
    expect(m.invalidateVoters).toHaveBeenCalledWith("bob", "post");
    expect(m.signal).not.toHaveBeenCalled();
    expect(m.invalidateFollowing).not.toHaveBeenCalled();
  });

  it("new comment: the cached threads of the post and the parent are invalidated, and 'commented' recorded", async () => {
    await afterBroadcast("alice", "comment", { mode: "create", parentAuthor: "carol", parentPermlink: "re-x", permlink: "re-carol-1", body: "hi", root }, TX);
    expect(m.invalidate).toHaveBeenCalledWith([root, { author: "carol", permlink: "re-x" }]);
    expect(m.signal).toHaveBeenCalledWith("alice", "comment", "bob/post");
  });

  it("edit and delete of a reply: thread invalidation only", async () => {
    await afterBroadcast("alice", "comment", { mode: "edit", parentAuthor: "bob", parentPermlink: "post", permlink: "re-bob-1", body: "fixed", root }, TX);
    await afterBroadcast("alice", "deleteComment", { permlink: "re-bob-1", root }, TX);
    expect(m.invalidate).toHaveBeenLastCalledWith([root, { author: "alice", permlink: "re-bob-1" }]);
    expect(m.signal).not.toHaveBeenCalled();
    expect(m.invalidatePost).not.toHaveBeenCalled();
    expect(m.invalidateSnap).not.toHaveBeenCalled();
  });

  it("delete of a root post: hidden in the mirror, its page and the feeds expired now, the proxy forgets it", async () => {
    m.markDeleted.mockResolvedValue("POST");
    await afterBroadcast("alice", "deleteComment", { permlink: "my-post", root: { author: "alice", permlink: "my-post" } }, TX);
    expect(m.markDeleted).toHaveBeenCalledWith("alice", "my-post");
    expect(m.invalidatePost).toHaveBeenCalledWith("alice", "my-post", "now");
    expect(m.forgetExistence).toHaveBeenCalledWith({ kind: "post", author: "alice", permlink: "my-post" });
    // Not mirrored (older than the mirror), still its own root: its page is expired.
    m.markDeleted.mockResolvedValue(null);
    await afterBroadcast("alice", "deleteComment", { permlink: "old", root: { author: "alice", permlink: "old" } }, TX);
    expect(m.invalidatePost).toHaveBeenLastCalledWith("alice", "old", "now");
  });

  it("delete of a snap: hidden in the mirror, its page and the timelines expired", async () => {
    m.markDeleted.mockResolvedValue("SNAP");
    await afterBroadcast("alice", "deleteComment", { permlink: "s1", root: { author: "peak.snaps", permlink: "container" } }, TX);
    expect(m.invalidateSnap).toHaveBeenCalledWith("alice", "s1");
    expect(m.invalidatePost).not.toHaveBeenCalled();
  });

  it("follow and join: pending state plus an affinity signal; leaving removes it", async () => {
    await afterBroadcast("alice", "follow", { following: "bob", follow: true }, TX);
    expect(m.pending).toHaveBeenCalledWith("alice", "follow", "bob", 1, TX);
    expect(m.signal).toHaveBeenCalledWith("alice", "follow", "bob");
    await afterBroadcast("alice", "community", { community: "hive-1", subscribe: false }, null);
    expect(m.pending).toHaveBeenCalledWith("alice", "community", "hive-1", 0, null);
    expect(m.unsignal).toHaveBeenCalledWith("alice", "community", "hive-1");
  });

  it("follow and unfollow: the viewer's cached follow list (the Following feed) is invalidated; joins leave it", async () => {
    await afterBroadcast("alice", "community", { community: "hive-1", subscribe: true }, TX);
    expect(m.invalidateFollowing).not.toHaveBeenCalled();
    await afterBroadcast("alice", "follow", { following: "bob", follow: true }, TX);
    await afterBroadcast("alice", "follow", { following: "bob", follow: false }, TX);
    expect(m.invalidateFollowing).toHaveBeenCalledTimes(2);
    expect(m.invalidateFollowing).toHaveBeenCalledWith("alice");
  });

  it("reblog and undo: a pending state for the viewer's own control, the rebloggers list expired; no interest signal here (the index adds it)", async () => {
    await afterBroadcast("alice", "reblog", { author: "bob", permlink: "post", reblog: true }, TX);
    expect(m.pending).toHaveBeenCalledWith("alice", "reblog", "bob/post", 1, TX);
    await afterBroadcast("alice", "reblog", { author: "bob", permlink: "post", reblog: false }, null);
    expect(m.pending).toHaveBeenCalledWith("alice", "reblog", "bob/post", 0, null);
    expect(m.invalidateRebloggers).toHaveBeenCalledWith("bob", "post");
    expect(m.signal).not.toHaveBeenCalled();
  });
});

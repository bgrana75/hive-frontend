import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/**
 * Expected refusals never reach the render (docs/HAFSQL_NOTES.md §16 "Expected refusals"): with
 * HafSQL reserved (an anonymous reader) and every Hive API call refused ("not tried": a budget or
 * share spent), each optional read answers its documented "not available now" value, cached for
 * seconds, and nothing escapes as HafsqlReservedError or a "busy" HiveRpcError. One case per read
 * moved onto `refusable`; a read documented to throw may throw only `ReadRefusedError`, which its
 * callers catch.
 */

const m = vi.hoisted(() => ({ cacheLife: vi.fn(), session: null as unknown }));
vi.mock("next/cache", () => ({ cacheLife: m.cacheLife, cacheTag: () => undefined, updateTag: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/hafsql", async () => {
  const { HafsqlReservedError } = await vi.importActual<typeof import("@/server/hafsql/errors")>("@/server/hafsql/errors");
  return (await import("@/test/hafsql-mock")).hafsqlMock(vi.fn().mockRejectedValue(new HafsqlReservedError()));
});
vi.mock("@/server/hive-rpc", async (original) => {
  const { HiveRpcError } = await vi.importActual<typeof import("@/server/hive-rpc/client")>("@/server/hive-rpc/client");
  return {
    ...(await original<typeof import("@/server/hive-rpc")>()),
    HiveRpcError,
    hiveRpc: { call: async (method: string) => Promise.reject(new HiveRpcError("busy", method, "not tried (anonymous-pages): the call budget is spent")) },
  };
});
vi.mock("@/server/db", () => ({
  getDb: () => ({
    // The mirror's author counts (people search); every other query of ours answers nothing.
    $queryRaw: async (sql: TemplateStringsArray) => {
      const text = sql.join("");
      if (text.includes("GROUP BY author")) return [{ author: "alice", posts: BigInt(3) }];
      // One like of an item older than the mirror (the Likes tab then reads it from the chain).
      if (text.includes('FROM "like" k')) return [{ author: "bob", permlink: "old", liked_at: new Date("2026-01-01T00:00:00Z") }];
      return [];
    },
    community: { findMany: async () => [] },
    pendingAction: { findMany: async () => [] },
  }),
}));
vi.mock("@/domain/session/session.data", () => ({ getSession: async () => m.session }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/server/logger", async (original) => ({
  ...(await original<typeof import("@/server/logger")>()),
  createLogger: () => ({ info: () => undefined, error: () => undefined }),
}));

const { REFUSED_CACHE_LIFE } = await import("./source");
const { refusable } = await import("./source.data");
const { expectedRefusal, ReadRefusedError } = await import("@/server/refusal");
const wallet = await import("@/domain/wallet/wallet.data");
const governance = await import("@/domain/governance/governance.data");
const user = await import("@/domain/user/user.data");
const directory = await import("@/domain/user/user-directory.data");
const search = await import("@/domain/search/search.data");
const community = await import("@/domain/community/community.data");
const vote = await import("@/domain/vote/vote.data");
const viewer = await import("@/domain/viewer/viewer.data");
const following = await import("@/domain/feed/following.data");
const notification = await import("@/domain/notification/notification.data");
const { NOTIFICATION_DEFAULTS } = await import("@/domain/notification/notification");
const post = await import("@/domain/post/post.data");
const snap = await import("@/domain/snap/snap.data");
const liked = await import("@/domain/like/liked.data");
const content = await import("@/domain/content/content.data");
const appAuthority = await import("@/domain/app-authority/app-authority.data");

/** Fails when `read` rejects with anything but ReadRefusedError (a raw gateway refusal escaped). */
async function settle<T>(read: Promise<T>): Promise<unknown> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ReadRefusedError) return "threw ReadRefusedError";
    throw new Error(`escaped: ${error instanceof Error ? error.name : String(error)} (expected refusal: ${expectedRefusal(error)})`);
  }
}

beforeEach(() => {
  m.cacheLife.mockClear();
  m.session = null;
});

describe("reads refused now answer their 'not available' value", () => {
  it.each([
    ["wallet balances", () => wallet.getWallet("bob"), "unavailable"],
    ["wallet history", () => wallet.getWalletHistory("bob", "all", null), null],
    ["the share price (callers catch)", () => wallet.getVestingRatio(), "threw ReadRefusedError"],
    ["witnesses page", () => governance.getWitnessPage(null), null],
    ["one witness", () => governance.findWitness("bob"), null],
    ["proposals page", () => governance.getProposalPage("active", null), null],
    ["funding line", () => governance.getFundingFacts(), { thresholdHp: null, dailyBudget: null }],
    ["followers", () => user.getUserList("bob", "followers", null), { users: [], nextCursor: null, degraded: "refused" }],
    ["KE ratio (the action catches)", () => user.getAuthorKe("bob"), "threw ReadRefusedError"],
    ["people (search catches)", () => directory.findPeople("zzz"), "threw ReadRefusedError"],
    ["community rules and team", () => community.getCommunityExtras("hive-123456"), null],
    ["profile communities", () => community.getAccountCommunities("bob"), null],
    ["vote counts", () => vote.getVoteCounts([{ author: "bob", permlink: "p" }]), null],
    ["voters page (the action catches)", () => vote.getVotersPage("bob", "p", "value", null), "threw ReadRefusedError"],
    ["voters summary (the action catches)", () => vote.getVotersSummary("bob", "p"), "threw ReadRefusedError"],
    ["own vote in the voters list", () => vote.getVoterOf("bob", "p", "alice"), null],
    ["voting power (the action catches)", () => vote.getVotePower("alice"), "threw ReadRefusedError"],
    ["header mana (the action catches)", () => vote.getViewerMana("alice"), "threw ReadRefusedError"],
    ["follow graph (callers catch)", () => following.readFollowGraph("alice"), "threw ReadRefusedError"],
    ["joined communities (callers catch)", () => viewer.readJoined("alice"), "threw ReadRefusedError"],
    ["a post outside the mirror (the page catches)", () => post.getPostPage("bob", "old-post"), "threw ReadRefusedError"],
    ["a snap outside the mirror (the page catches)", () => snap.getSnapPage("bob", "old-snap"), "threw ReadRefusedError"],
    ["a community's pinned posts", () => post.getPinnedPosts("hive-123456"), []],
    ["an author's older posts (the list's chain part)", () => content.authorChainPage("bob", "post", { beforeId: null, createdBefore: null, last: null }, 20), null],
    ["a community's older posts (the list's chain part)", () => content.scopeChainPage({ kind: "community", name: "hive-123456" }, { beforeId: null, createdBefore: null, last: null }, 20), null],
    ["the app's posting authority (callers treat it as unknown)", () => appAuthority.getAppAuthorityStatus("alice"), "threw ReadRefusedError"],
  ] as [string, () => Promise<unknown>, unknown][])("%s", async (_name, read, expected) => {
    await expect(settle(read())).resolves.toEqual(expected);
  });

  it("the Likes tab keeps what the mirror has and says the older likes could not be read", async () => {
    await expect(settle(liked.getLikedContent("alice", null))).resolves.toMatchObject({ items: [], degraded: "refused" });
  });

  it("people search says so instead of 'no results'", async () => {
    const page = await settle(search.searchPeople("zzz", 1));
    expect(page).toMatchObject({ items: [], hasNext: false, degraded: "refused" });
  });

  it("the Following feed says so instead of 'you follow no one'", async () => {
    m.session = testSession("alice");
    await expect(settle(following.getFollowingFeed(null))).resolves.toMatchObject({ status: "ok", followingCount: 0, degraded: "refused" });
  });

  it("the viewer's governance state is unavailable", async () => {
    m.session = testSession("alice");
    await expect(settle(governance.getViewerGovernance())).resolves.toEqual({ status: "unavailable" });
  });

  it("the viewer batch leaves each refused part unknown", async () => {
    m.session = testSession("alice");
    const result = await settle(
      viewer.getViewerState({ votes: [{ author: "bob", permlink: "p" }], follows: ["bob"], communities: ["hive-123456"], reblogs: [{ author: "bob", permlink: "p" }], muted: ["bob"] }),
    );
    expect(result).toMatchObject({ status: "ok", state: { votes: null, follows: null, communities: null, reblogs: null, muted: null } });
  });

  it("notifications list the refused sources as unavailable and keep the rest", async () => {
    const page = await settle(notification.readNotificationPage("alice", "all", null, { lastReadAt: null, settings: { ...NOTIFICATION_DEFAULTS } }));
    expect(page).toMatchObject({ unavailable: expect.arrayContaining(["social", "wallet"]) });
  });

  it("refusable rethrows anything that is not an expected refusal, and caches nothing for it", async () => {
    await expect(refusable("x", () => Promise.reject(new TypeError("bug")), null)).rejects.toThrow(TypeError);
    await expect(refusable("x", async () => 42, null)).resolves.toBe(42);
    expect(m.cacheLife).not.toHaveBeenCalled();
  });

  it("a refused value is cached for seconds only", async () => {
    await governance.getWitnessPage("refused-cache-probe");
    expect(m.cacheLife).toHaveBeenCalledWith(REFUSED_CACHE_LIFE);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  dbConfigured: true,
  communityMirrored: vi.fn(),
  mirroredState: vi.fn(),
  mirroredAuthor: vi.fn(),
  chainPresence: vi.fn(),
  accountPresence: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ isDbConfigured: () => m.dbConfigured }));
vi.mock("@/server/singleton", () => ({ singleton: <T>(_key: string, create: () => T) => create() }));
vi.mock("@/domain/community/community.data", () => ({ isCommunityMirrored: m.communityMirrored }));
vi.mock("@/domain/content/content.data", () => ({
  mirroredContentState: m.mirroredState,
  isMirroredAuthor: m.mirroredAuthor,
  chainContentPresence: m.chainPresence,
}));
vi.mock("@/domain/user/user.data", () => ({ accountPresence: m.accountPresence }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  m.dbConfigured = true;
});

const load = async () => (await import("./existence.data")).targetExists;

describe("targetExists", () => {
  it("a post: the mirror first, then the chain; missing only when the chain says so (or deleted)", async () => {
    const targetExists = await load();
    m.mirroredState.mockResolvedValue("live");
    expect(await targetExists({ kind: "post", author: "a", permlink: "live" })).toBe("exists");
    expect(m.chainPresence).not.toHaveBeenCalled();

    m.mirroredState.mockResolvedValue(null);
    for (const [chain, answer] of [["live", "exists"], ["deleted", "missing"], ["missing", "missing"], ["unknown", null]] as const) {
      m.chainPresence.mockResolvedValue(chain);
      expect(await targetExists({ kind: "post", author: "a", permlink: `p-${chain}` }), chain).toBe(answer);
    }
  });

  it("an account: a mirrored author exists at once; otherwise the profile read decides, unknown stays unknown", async () => {
    const targetExists = await load();
    m.mirroredAuthor.mockResolvedValueOnce(true);
    expect(await targetExists({ kind: "account", name: "alice" })).toBe("exists");
    expect(m.accountPresence).not.toHaveBeenCalled();
    m.mirroredAuthor.mockResolvedValue(false);
    m.accountPresence.mockResolvedValueOnce("missing").mockResolvedValueOnce("unknown");
    expect(await targetExists({ kind: "account", name: "nobody" })).toBe("missing");
    expect(await targetExists({ kind: "account", name: "maybe" })).toBeNull();
  });

  it("a community: the mirror decides, as on its page; without our database nothing is said", async () => {
    const targetExists = await load();
    m.communityMirrored.mockResolvedValueOnce(false);
    expect(await targetExists({ kind: "community", name: "hive-1" })).toBe("missing");
    m.dbConfigured = false;
    expect(await targetExists({ kind: "community", name: "hive-2" })).toBeNull();
  });

  it("remembers answers, shares a running lookup, and turns a failure into 'cannot tell'", async () => {
    const targetExists = await load();
    m.mirroredState.mockResolvedValue(null);
    m.chainPresence.mockResolvedValue("missing");
    const target = { kind: "post", author: "a", permlink: "gone" } as const;
    const [first, second] = await Promise.all([targetExists(target), targetExists(target)]);
    expect([first, second]).toEqual(["missing", "missing"]);
    expect(await targetExists(target)).toBe("missing");
    expect(m.chainPresence).toHaveBeenCalledTimes(1);

    m.mirroredState.mockRejectedValue(new Error("db down"));
    expect(await targetExists({ kind: "post", author: "a", permlink: "other" })).toBeNull();
  });

  it("'unavailable' when no source can read it now: passed on, never remembered, and looked up with the existence share", async () => {
    const { currentRequestAccess, withRequestAccess } = await import("@/server/request-access");
    const targetExists = await load();
    m.mirroredState.mockResolvedValue(null);
    let seen: unknown;
    m.chainPresence.mockImplementation(async () => {
      seen = currentRequestAccess();
      return "unavailable";
    });
    const target = { kind: "post", author: "a", permlink: "deep" } as const;
    expect(await withRequestAccess({ signedIn: false }, () => targetExists(target))).toBe("unavailable");
    expect(seen).toEqual({ signedIn: false, existenceCheck: true });
    m.chainPresence.mockResolvedValue("live");
    expect(await targetExists(target)).toBe("exists");
    expect(m.chainPresence).toHaveBeenCalledTimes(2);
  });
});

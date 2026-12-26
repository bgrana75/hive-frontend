import { beforeEach, describe, expect, it, vi } from "vitest";

/** The cross-post check's reads: the post page's facts, hivemind's community row, the derived key's presence. */

const m = vi.hoisted(() => ({
  page: null as unknown,
  pageFails: false,
  presence: "missing" as string,
  query: vi.fn(),
}));

vi.mock("@/domain/post/post.data", () => ({
  getPostPage: async () => {
    if (m.pageFails) throw new Error("down");
    return m.page;
  },
}));
vi.mock("@/domain/content/content.data", () => ({ chainContentPresence: async () => m.presence }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(m.query));

const { checkCrossPostFor } = await import("./cross-post.data");

const input = { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-222", message: "" };
const page = (change: Record<string, unknown> = {}) => ({
  post: { author: { name: "bob" }, permlink: "my-trip", title: "My trip", community: { name: "hive-111" }, visibility: { hidden: false, reasons: [] } },
  focus: null,
  ...change,
});

beforeEach(() => {
  m.page = page();
  m.pageFails = false;
  m.presence = "missing";
  m.query.mockReset();
  m.query.mockResolvedValue([{ type_id: 1, role_id: null }]);
});

describe("checkCrossPostFor", () => {
  it("confirms the original for the signer, asking hivemind about the target and the account", async () => {
    expect(await checkCrossPostFor("alice", input)).toEqual({ ok: true, original: { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-111" } });
    expect(m.query.mock.calls[0][1]).toEqual(["hive-222", "alice"]);
  });

  it.each([
    ["not-found", () => (m.page = null)],
    ["not-root", () => (m.page = page({ focus: { author: "bob", permlink: "re-x" } }))],
    ["is-cross-post", () => (m.page = page({ post: { ...page().post, crossPost: { by: { name: "carol" } } } }))],
    ["hidden", () => (m.page = page({ post: { ...page().post, visibility: { hidden: true, reasons: ["muteList"] } } }))],
    ["community-not-found", () => m.query.mockResolvedValue([])],
    ["muted", () => m.query.mockResolvedValue([{ type_id: 1, role_id: -2 }])],
    ["already-cross-posted", () => (m.presence = "live")],
    ["unavailable", () => (m.presence = "unknown")],
    ["unavailable", () => (m.pageFails = true)],
    ["unavailable", () => m.query.mockRejectedValue(new Error("timeout"))],
  ])("says %s", async (problem, arrange) => {
    arrange();
    expect(await checkCrossPostFor("alice", input)).toEqual({ ok: false, problem });
  });

  it("lets a deleted cross-post be written again", async () => {
    m.presence = "deleted";
    expect((await checkCrossPostFor("alice", input)).ok).toBe(true);
  });
});

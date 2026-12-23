import { beforeEach, describe, expect, it, vi } from "vitest";

import { HiveRpcError } from "@/server/hive-rpc";

const m = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call: m.call } }));

const { getContentDeletion } = await import("./content-deletion.data");

const content = (over: Record<string, unknown> = {}) => ({
  author: "alice",
  permlink: "my-post",
  root_author: "alice",
  root_permlink: "my-post",
  children: 0,
  net_rshares: 0,
  last_payout: "1969-12-31T23:59:59",
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe("getContentDeletion (fresh from a Hive API node)", () => {
  it("allowed: no replies, no net votes, not paid out; the root the delete names", async () => {
    m.call.mockImplementation(async (_method, _params, schema) => schema.parse(content()));
    expect(await getContentDeletion("alice", "my-post")).toEqual({ block: null, root: { author: "alice", permlink: "my-post" } });
    expect(m.call.mock.calls[0].slice(0, 2)).toEqual(["condenser_api.get_content", ["alice", "my-post"]]);
  });

  it("kept: says why; a snap names its container as root", async () => {
    m.call.mockImplementation(async (_m, _p, schema) => schema.parse(content({ net_rshares: "1200", root_author: "peak.snaps", root_permlink: "c" })));
    expect(await getContentDeletion("alice", "my-post")).toEqual({ block: "votes", root: { author: "peak.snaps", permlink: "c" } });
    m.call.mockImplementation(async (_m, _p, schema) => schema.parse(content({ last_payout: "2026-12-20T10:00:00" })));
    expect((await getContentDeletion("alice", "my-post"))?.block).toBe("paid-out");
  });

  it("null for an unknown comment (or an empty answer); throws when no node answers", async () => {
    m.call.mockRejectedValueOnce(new HiveRpcError("rpc", "condenser_api.get_content", "Assert Exception:Post alice/x does not exist", { code: -32602 }));
    expect(await getContentDeletion("alice", "x")).toBeNull();
    m.call.mockImplementationOnce(async (_m, _p, schema) => schema.parse(content({ author: "", permlink: "" })));
    expect(await getContentDeletion("alice", "my-post")).toBeNull();
    m.call.mockRejectedValueOnce(new HiveRpcError("unavailable", "condenser_api.get_content", "no node answered"));
    await expect(getContentDeletion("alice", "my-post")).rejects.toThrow(/no node/);
    expect(await getContentDeletion("alice", "BAD PERMLINK")).toBeNull();
  });
});

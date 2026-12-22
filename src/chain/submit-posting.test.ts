import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PostingOperation } from "@/lib/hive-operations";

import { createSubmitPosting, type SubmitPostingDeps } from "./submit-posting";

/** The one switch between wallet and server signing (docs/AUTH.md §9), with fake wallet and server. */

const TX = "c".repeat(40);
const operations: PostingOperation[] = [["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "like", json: "{}" }]];

let deps: { broadcast: ReturnType<typeof vi.fn<SubmitPostingDeps["broadcast"]>>; isWalletConnected: ReturnType<typeof vi.fn<SubmitPostingDeps["isWalletConnected"]>> };
let submit: ReturnType<typeof createSubmitPosting>;

beforeEach(() => {
  deps = {
    broadcast: vi.fn<SubmitPostingDeps["broadcast"]>(async () => ({ ok: true, value: { txId: TX } })),
    isWalletConnected: vi.fn<SubmitPostingDeps["isWalletConnected"]>(async () => false),
  };
  submit = createSubmitPosting(deps);
});

const wallet = { account: "alice", signing: "wallet" as const };
const server = { account: "alice", signing: "server" as const };

describe("submitPosting", () => {
  it("signs in the wallet for a wallet session and never asks the server", async () => {
    const viaServer = vi.fn();
    expect(await submit(wallet, { operations: [...operations], viaServer })).toEqual({ ok: true, value: { txId: TX } });
    expect(deps.broadcast).toHaveBeenCalledWith("alice", [...operations]);
    expect(viaServer).not.toHaveBeenCalled();
  });

  it("asks the server for a server session; the result is marked as recorded by the server", async () => {
    const viaServer = vi.fn(async () => ({ success: true as const, data: { txId: TX } }));
    expect(await submit(server, { operations: [...operations], viaServer })).toEqual({ ok: true, value: { txId: TX, recorded: true } });
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("falls back to a connected wallet only when server signing is unavailable for this user", async () => {
    deps.isWalletConnected.mockResolvedValue(true);
    for (const error of ["authority-missing", "server-signing-off"]) {
      deps.broadcast.mockClear();
      expect(await submit(server, { operations: [...operations], viaServer: async () => ({ success: false, error }) })).toEqual({ ok: true, value: { txId: TX } });
      expect(deps.broadcast).toHaveBeenCalledTimes(1);
    }
    deps.broadcast.mockClear();
    for (const error of ["rc-exhausted", "rate-limited", "failed", "unavailable", "something-new"]) {
      const result = await submit(server, { operations: [...operations], viaServer: async () => ({ success: false, error }) });
      expect(result.ok).toBe(false);
    }
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("returns the server's error when no wallet is connected, and 'failed' when the action throws", async () => {
    expect(await submit(server, { operations: [...operations], viaServer: async () => ({ success: false, error: "authority-missing" }) })).toEqual({
      ok: false,
      error: "authority-missing",
    });
    expect(await submit(server, { operations: [...operations], viaServer: async () => Promise.reject(new Error("network")) })).toEqual({ ok: false, error: "failed" });
  });
});

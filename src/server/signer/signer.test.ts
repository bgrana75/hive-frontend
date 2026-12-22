import { describe, expect, it, vi } from "vitest";

import { transactionSigners, type HiveOperation, type SignedTransaction } from "@/server/hive-crypto";
import { generateTestKey } from "@/server/hive-crypto/testing";

import { createSigner, isSignableOperation, SignerError, TRANSACTION_EXPIRATION_MS, type SignerDeps } from "./signer";

/**
 * The signer gateway with a throwaway key and a mocked chain: nothing is broadcast anywhere. The
 * transaction it produces is checked by recovering the signer from the signature over its digest.
 */

const HEAD = { refBlockNum: 0xe1ff, refBlockPrefix: 0x12345678, time: new Date("2026-12-22T10:00:00Z") };

const like = (account = "alice"): HiveOperation => [
  "custom_json",
  { required_auths: [], required_posting_auths: [account], id: "like", json: JSON.stringify(["like", { account, author: "bob", permlink: "p" }]) },
];

class FakeRpcError extends Error {}

function setup(overrides: Partial<SignerDeps> = {}) {
  const key = generateTestKey();
  const sent: SignedTransaction[] = [];
  const deps: SignerDeps = {
    enabled: () => true,
    readKey: () => key.wif,
    getHeadBlock: async () => HEAD,
    broadcast: vi.fn(async (transaction: unknown) => {
      sent.push(transaction as SignedTransaction);
    }),
    describeError: (error) => ({ refused: error instanceof FakeRpcError, message: error instanceof Error ? error.message : "" }),
    ...overrides,
  };
  return { key, sent, deps, signer: createSigner(deps) };
}

describe("signAndBroadcast", () => {
  it("signs one transaction with the app key and broadcasts it; the signature recovers to that key", async () => {
    const { key, sent, signer } = setup();
    const { txId } = await signer.signAndBroadcast([like(), like("alice")]);
    expect(sent).toHaveLength(1);
    const [transaction] = sent;
    expect(transaction).toMatchObject({
      ref_block_num: HEAD.refBlockNum,
      ref_block_prefix: HEAD.refBlockPrefix,
      expiration: new Date(HEAD.time.getTime() + TRANSACTION_EXPIRATION_MS).toISOString().slice(0, 19),
      operations: [like(), like()],
      extensions: [],
    });
    expect(transaction.signatures).toHaveLength(1);
    const verified = transactionSigners(transaction);
    expect(verified.signers).toEqual([key.publicKey]);
    expect(verified.txId).toBe(txId);
    expect(txId).toMatch(/^[0-9a-f]{40}$/);
  });

  it("produces a signature that no longer verifies when the operations are changed", async () => {
    const { key, sent, signer } = setup();
    await signer.signAndBroadcast([like()]);
    const tampered = { ...sent[0], operations: [like("mallory")] };
    expect(transactionSigners(tampered).signers).not.toEqual([key.publicKey]);
  });

  it("refuses everything outside the allow-list, before signing anything", async () => {
    const { deps, signer } = setup();
    const refused: HiveOperation[][] = [
      [["transfer", { from: "alice", to: "mallory", amount: "1.000 HIVE", memo: "" }]],
      [["vote", { voter: "alice", author: "bob", permlink: "p", weight: 10000 }]],
      [["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "sm_market_sale", json: "{}" }]],
      [["custom_json", { required_auths: ["alice"], required_posting_auths: [], id: "like", json: "[]" }]],
      [["custom_json", { required_auths: [], required_posting_auths: ["alice", "bob"], id: "like", json: "[]" }]],
      [["custom_json", { required_auths: [], required_posting_auths: ["alice"], id: "like", json: "x".repeat(9000) }]],
      [["account_update2", { account: "alice", posting: {}, json_metadata: "", posting_json_metadata: "", extensions: [] }]],
      [],
      Array.from({ length: 6 }, () => like()),
      [like(), ["transfer", { from: "alice", to: "mallory", amount: "1.000 HIVE", memo: "" }]],
    ];
    for (const operations of refused) {
      await expect(signer.signAndBroadcast(operations)).rejects.toMatchObject({ kind: "not-allowed" });
    }
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("stops at once when the kill switch is on, even between signing and sending", async () => {
    let enabled = false;
    const { deps, signer } = setup({ enabled: () => enabled });
    expect(signer.status()).toBe("switched-off");
    await expect(signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "switched-off" });

    let calls = 0;
    const flipping = setup({ enabled: () => ++calls < 2 });
    await expect(flipping.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "switched-off" });
    expect(flipping.deps.broadcast).not.toHaveBeenCalled();
    enabled = true;
    expect(signer.status()).toBe("ready");
    expect(deps.broadcast).not.toHaveBeenCalled();
  });

  it("reports a missing or invalid key without ever exposing it", async () => {
    const missing = setup({ readKey: () => null });
    expect(missing.signer.status()).toBe("not-configured");
    await expect(missing.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "not-configured" });

    const onKeyInvalid = vi.fn();
    const invalid = setup({ readKey: () => "5Knot-a-valid-key", onKeyInvalid });
    expect(invalid.signer.status()).toBe("invalid-key");
    expect(onKeyInvalid).toHaveBeenCalledTimes(1);
    const error = await invalid.signer.signAndBroadcast([like()]).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SignerError);
    expect(JSON.stringify(error)).not.toContain("5Knot");
    expect(String(error)).not.toContain("5Knot");
  });

  it("never puts the key in its errors, its status or anything it returns", async () => {
    const { key, signer } = setup({
      broadcast: async () => {
        throw new FakeRpcError("Missing Posting Authority alice");
      },
    });
    const error = await signer.signAndBroadcast([like()]).catch((caught: unknown) => caught);
    for (const text of [String(error), JSON.stringify(error), JSON.stringify(signer), signer.status()]) {
      expect(text).not.toContain(key.wif);
    }
  });

  it("maps the chain's refusals to clear kinds, with the transaction id for the audit", async () => {
    const refuse = (message: string) =>
      setup({
        broadcast: async () => {
          throw new FakeRpcError(message);
        },
      }).signer.signAndBroadcast([like()]);
    await expect(refuse("Account: alice has 10 RC, needs 2000 RC. Please wait to transact, or power up HIVE.")).rejects.toMatchObject({
      kind: "rc-exhausted",
      txId: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
    await expect(refuse("Missing Posting Authority alice")).rejects.toMatchObject({ kind: "authority-missing" });
    await expect(refuse("something else")).rejects.toMatchObject({ kind: "rejected" });
  });

  it("treats a duplicate (a retry the node already has) as accepted, and a network failure as unavailable", async () => {
    const duplicate = setup({
      broadcast: async () => {
        throw new FakeRpcError("Duplicate transaction check failed");
      },
    });
    await expect(duplicate.signer.signAndBroadcast([like()])).resolves.toEqual({ txId: expect.stringMatching(/^[0-9a-f]{40}$/) });
    const down = setup({
      broadcast: async () => {
        throw new Error("no node answered");
      },
    });
    await expect(down.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "unavailable" });
    const noHead = setup({
      getHeadBlock: async () => {
        throw new Error("down");
      },
    });
    await expect(noHead.signer.signAndBroadcast([like()])).rejects.toMatchObject({ kind: "unavailable", txId: null });
  });
});

describe("isSignableOperation", () => {
  it("accepts a like custom_json for one account", () => {
    expect(isSignableOperation(like())).toBe(true);
  });
});

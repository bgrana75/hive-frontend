import { describe, expect, it, vi } from "vitest";

import { createAccountOperation, type NewAccountPublicKeys } from "@/domain/account-creation/account-creation-operation";
import { generateAccountKeys, transactionSigners, type HiveOperation, type SignedTransaction } from "@/server/hive-crypto";
import { generateTestKey } from "@/server/hive-crypto/testing";

import { createAccountCreator, CreatorError, isCreatableOperation, KEY_CHECK_TTL_MS, prepareAccountKeys, type CreatorDeps } from "./creator";

/**
 * The account creator with throwaway keys and a mocked chain: nothing is broadcast anywhere. Checks
 * the active key's allow-list (one exact operation shape, nothing else), the startup key check and
 * the transaction it signs.
 */

const CREATOR = "hivebrapp";
const HEAD = { refBlockNum: 0x1234, refBlockPrefix: 0x9abcdef0, time: new Date("2026-12-23T10:00:00Z") };

const keys = (): NewAccountPublicKeys => generateAccountKeys().publicKeys;
const valid = (k = keys()) => createAccountOperation(CREATOR, "newuser", k) as unknown as HiveOperation;

/** A deep copy of the valid operation with `change` applied to its body. */
function variant(change: (body: Record<string, unknown>) => void): HiveOperation {
  const [name, body] = valid();
  const copy = structuredClone(body) as Record<string, unknown>;
  change(copy);
  return [name, copy];
}

describe("isCreatableOperation (the active key's allow-list)", () => {
  it("accepts exactly the operation the domain builder makes", () => {
    expect(isCreatableOperation(valid(), CREATOR)).toBe(true);
  });

  it("refuses every other operation, whatever its content", () => {
    const k = keys();
    const others: HiveOperation[] = [
      ["transfer", { from: CREATOR, to: "x", amount: "1.000 HIVE", memo: "" }],
      ["transfer_to_vesting", { from: CREATOR, to: "x", amount: "1.000 HIVE" }],
      ["delegate_vesting_shares", { delegator: CREATOR, delegatee: "x", vesting_shares: "1.000000 VESTS" }],
      ["claim_account", { creator: CREATOR, fee: "0.000 HIVE", extensions: [] }],
      ["account_update", { account: CREATOR, active: { weight_threshold: 1, account_auths: [], key_auths: [[k.active, 1]] }, memo_key: k.memo, json_metadata: "" }],
      ["account_update2", { account: CREATOR, json_metadata: "", posting_json_metadata: "", extensions: [] }],
      ["custom_json", { required_auths: [CREATOR], required_posting_auths: [], id: "rc", json: "[]" }],
      ["custom_json", { required_auths: [], required_posting_auths: [CREATOR], id: "rc", json: "[]" }],
      ["account_create", { ...valid()[1], fee: "3.000 HIVE" }],
      ["account_create_with_delegation", { ...valid()[1], fee: "3.000 HIVE", delegation: "0.000000 VESTS" }],
      ["change_recovery_account", { account_to_recover: "newuser", new_recovery_account: "x", extensions: [] }],
      ["request_account_recovery", { recovery_account: CREATOR, account_to_recover: "x", new_owner_authority: {}, extensions: [] }],
      ["vote", { voter: CREATOR, author: "a", permlink: "p", weight: 10000 }],
    ];
    for (const operation of others) expect(isCreatableOperation(operation, CREATOR), operation[0]).toBe(false);
    expect(isCreatableOperation(null, CREATOR)).toBe(false);
    expect(isCreatableOperation(["create_claimed_account"], CREATOR)).toBe(false);
    expect(isCreatableOperation(["create_claimed_account", valid()[1], "extra"], CREATOR)).toBe(false);
  });

  it("refuses every variation of the account creation", () => {
    const other = keys();
    const variations: [string, HiveOperation][] = [
      ["another creator", variant((b) => (b.creator = "someoneelse"))],
      ["creator = new name", variant((b) => (b.new_account_name = CREATOR))],
      ["invalid name", variant((b) => (b.new_account_name = "Bad_Name"))],
      ["too long name", variant((b) => (b.new_account_name = "a".repeat(17)))],
      ["a fee field", variant((b) => (b.fee = "0.000 HIVE"))],
      ["a delegation field", variant((b) => (b.delegation = "0.000000 VESTS"))],
      ["extensions", variant((b) => (b.extensions = [[0, {}]]))],
      ["json_metadata", variant((b) => (b.json_metadata = "{}"))],
      ["missing memo", variant((b) => delete b.memo_key)],
      ["invalid memo key", variant((b) => (b.memo_key = "STM1111111111111111111111111111111114T1Anm"))],
      ["memo = owner key", variant((b) => (b.memo_key = (b.owner as { key_auths: [string, number][] }).key_auths[0][0]))],
      ["owner threshold 2", variant((b) => ((b.owner as { weight_threshold: number }).weight_threshold = 2))],
      ["owner threshold 0", variant((b) => ((b.owner as { weight_threshold: number }).weight_threshold = 0))],
      ["owner key weight 2", variant((b) => ((b.owner as { key_auths: [string, number][] }).key_auths[0][1] = 2))],
      ["owner two keys", variant((b) => (b.owner as { key_auths: [string, number][] }).key_auths.push([other.owner, 1]))],
      ["owner no key", variant((b) => ((b.owner as { key_auths: unknown[] }).key_auths = []))],
      ["owner account auth", variant((b) => ((b.owner as { account_auths: unknown[] }).account_auths = [[CREATOR, 1]]))],
      ["active account auth", variant((b) => ((b.active as { account_auths: unknown[] }).account_auths = [[CREATOR, 1]]))],
      ["active weight as string", variant((b) => ((b.active as { key_auths: unknown[][] }).key_auths[0][1] = "1"))],
      ["active extra key", variant((b) => ((b.active as Record<string, unknown>).extra = true))],
      ["posting without the app account", variant((b) => ((b.posting as { account_auths: unknown[] }).account_auths = []))],
      ["posting another account", variant((b) => ((b.posting as { account_auths: unknown[] }).account_auths = [["attacker", 1]]))],
      ["posting app account + another", variant((b) => ((b.posting as { account_auths: unknown[] }).account_auths = [[CREATOR, 1], ["attacker", 1]]))],
      ["posting app account weight 2", variant((b) => ((b.posting as { account_auths: unknown[] }).account_auths = [[CREATOR, 2]]))],
      ["posting threshold 2", variant((b) => ((b.posting as { weight_threshold: number }).weight_threshold = 2))],
      ["posting two keys", variant((b) => (b.posting as { key_auths: [string, number][] }).key_auths.push([other.posting, 1]))],
      ["same key for owner and active", variant((b) => ((b.active as { key_auths: [string, number][] }).key_auths[0][0] = (b.owner as { key_auths: [string, number][] }).key_auths[0][0]))],
      ["a malformed key", variant((b) => ((b.posting as { key_auths: [string, number][] }).key_auths[0][0] = "STMnotakey"))],
    ];
    for (const [name, operation] of variations) expect(isCreatableOperation(operation, CREATOR), name).toBe(false);
  });

  it("refuses an operation that puts the creator's own active key on the new account", () => {
    const creatorKey = generateTestKey().publicKey;
    const k = { ...keys(), memo: creatorKey };
    expect(isCreatableOperation(valid(k), CREATOR)).toBe(true);
    expect(isCreatableOperation(valid(k), CREATOR, creatorKey)).toBe(false);
  });
});

class FakeRpcError extends Error {}

function setup(overrides: Partial<CreatorDeps> = {}, roles: { inActive?: boolean; inOwner?: boolean } = {}) {
  const key = generateTestKey();
  const ownerKey = generateTestKey();
  const sent: SignedTransaction[] = [];
  let clock = Date.parse("2026-12-23T10:00:00Z");
  const readAuthorities = vi.fn(async () => ({
    active: { weight_threshold: 1, key_auths: roles.inActive === false ? [[ownerKey.publicKey, 1] as const] : [[key.publicKey, 1] as const] },
    owner: { key_auths: roles.inOwner ? [[key.publicKey, 1] as const] : [[ownerKey.publicKey, 1] as const] },
    pendingClaimedAccounts: 2,
  }));
  const deps: CreatorDeps = {
    enabled: () => true,
    creator: CREATOR,
    readKey: () => key.wif,
    readAuthorities,
    getHeadBlock: async () => HEAD,
    broadcast: vi.fn(async (transaction: unknown) => {
      sent.push(transaction as SignedTransaction);
    }),
    describeError: (error) => ({ refused: error instanceof FakeRpcError, message: error instanceof Error ? error.message : "" }),
    now: () => clock,
    ...overrides,
  };
  return { key, sent, deps, readAuthorities, creator: createAccountCreator(deps), advance: (ms: number) => (clock += ms) };
}

describe("the startup key check", () => {
  it("is ready once the key is the app account's active key and not its owner key", async () => {
    const { creator } = setup();
    expect(creator.status()).toBe("unchecked");
    expect(await creator.checkKey()).toBe("ready");
    expect(creator.status()).toBe("ready");
  });

  it("refuses an owner key outright, and keeps refusing it", async () => {
    const { creator, advance } = setup({}, { inOwner: true });
    expect(await creator.checkKey()).toBe("owner-key");
    advance(KEY_CHECK_TTL_MS * 3);
    expect(creator.status()).toBe("owner-key");
    await expect(creator.createAccount(valid())).rejects.toMatchObject({ kind: "owner-key" });
  });

  it("refuses a key that is not in the active authority", async () => {
    const { creator, sent } = setup({}, { inActive: false });
    expect(await creator.checkKey()).toBe("key-mismatch");
    await expect(creator.createAccount(valid())).rejects.toMatchObject({ kind: "key-mismatch" });
    expect(sent).toHaveLength(0);
  });

  it("asks the chain again after the check expires", async () => {
    const { creator, readAuthorities, advance } = setup();
    await creator.checkKey();
    await creator.checkKey();
    expect(readAuthorities).toHaveBeenCalledTimes(1);
    advance(KEY_CHECK_TTL_MS + 1);
    expect(creator.status()).toBe("unchecked");
    await creator.checkKey();
    expect(readAuthorities).toHaveBeenCalledTimes(2);
  });

  it("stays unchecked when the chain cannot be asked", async () => {
    const { creator } = setup({ readAuthorities: async () => Promise.reject(new Error("down")) });
    expect(await creator.checkKey()).toBe("unchecked");
  });

  it("reports the kill switch, a missing key and an invalid key before anything else", async () => {
    expect(setup({ enabled: () => false }).creator.status()).toBe("switched-off");
    expect(setup({ readKey: () => null }).creator.status()).toBe("not-configured");
    expect(setup({ readKey: () => "not-a-key" }).creator.status()).toBe("invalid-key");
  });
});

describe("createAccount", () => {
  it("signs exactly one create_claimed_account with the active key and broadcasts it", async () => {
    const { creator, sent, key } = setup();
    const operation = valid();
    const { txId } = await creator.createAccount(operation);
    expect(sent).toHaveLength(1);
    expect(sent[0].operations).toEqual([operation]);
    expect(sent[0].expiration).toBe("2026-12-23T10:01:00");
    const verified = transactionSigners(sent[0]);
    expect(verified.signers).toEqual([key.publicKey]);
    expect(verified.txId).toBe(txId);
  });

  it("signs nothing that is not the allowed shape", async () => {
    const { creator, sent } = setup();
    await expect(creator.createAccount(["transfer", { from: CREATOR, to: "x", amount: "1.000 HIVE", memo: "" }])).rejects.toMatchObject({ kind: "not-allowed" });
    await expect(creator.createAccount(variant((b) => (b.creator = "other")))).rejects.toMatchObject({ kind: "not-allowed" });
    expect(sent).toHaveLength(0);
  });

  it("checks the kill switch again right before broadcasting", async () => {
    let calls = 0;
    const { creator, sent } = setup({ enabled: () => ++calls < 3 });
    await expect(creator.createAccount(valid())).rejects.toMatchObject({ kind: "switched-off" });
    expect(sent).toHaveLength(0);
  });

  it("treats a duplicate as accepted, a refusal as rejected with a key-free reason, no answer as unavailable", async () => {
    const duplicate = setup({ broadcast: async () => Promise.reject(new FakeRpcError("Duplicate transaction check failed")) });
    await expect(duplicate.creator.createAccount(valid())).resolves.toHaveProperty("txId");

    const noTokens = setup({ broadcast: async () => Promise.reject(new FakeRpcError("hivebrapp has no claimed accounts to create")) });
    await expect(noTokens.creator.createAccount(valid())).rejects.toMatchObject({ kind: "rejected", reason: "no-tokens" });

    const down = setup({ broadcast: async () => Promise.reject(new Error("timeout")) });
    const error = await down.creator.createAccount(valid()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CreatorError);
    expect((error as CreatorError).kind).toBe("unavailable");
    expect((error as CreatorError).txId).toMatch(/^[0-9a-f]{40}$/);
  });

  it("reads the token balance from the chain", async () => {
    expect(await setup().creator.tokenBalance()).toBe(2);
  });

  it("never serialises its key", async () => {
    const { creator, key } = setup();
    await creator.checkKey();
    expect(JSON.stringify(creator)).not.toContain(key.wif);
    expect(String(creator.status())).not.toContain(key.wif);
  });
});

describe("prepareAccountKeys", () => {
  it("hands only the owner key to the sealer and returns four distinct public keys", () => {
    const seal = vi.fn((account: string, ownerWif: string, ownerPublicKey: string) => ({ account, length: ownerWif.length, ownerPublicKey }));
    const prepared = prepareAccountKeys("newuser", seal);
    expect(seal).toHaveBeenCalledTimes(1);
    expect(prepared.sealed.ownerPublicKey).toBe(prepared.publicKeys.owner);
    expect(new Set(Object.values(prepared.publicKeys)).size).toBe(4);
    expect(isCreatableOperation(createAccountOperation(CREATOR, "newuser", prepared.publicKeys), CREATOR)).toBe(true);
  });
});

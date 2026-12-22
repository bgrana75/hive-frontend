import { describe, expect, it } from "vitest";

import type { PostingAuthority } from "@/domain/session/challenge";

import { hasAppAuthority, MAX_AUTHORITY_MEMBERSHIP, planAuthorityChange } from "./app-authority";

/**
 * The grant/revoke builder against authority fixtures shaped like real accounts. The invariant
 * under test: everything except the app account's own entry is sent back exactly as it was, and
 * nothing but the posting authority is ever in the operation.
 */

const APP = "hivebrapp";
const K1 = "STM6LLegbAgLAy28EHrffBVuANFWcFgmqRMW13wBmTExqFE9SCkg4";
const K2 = "STM7Ytm4ZFsxa9yMv5rgQcFEnxs5bsPnzyAiyq6SorrsWvsmWBUAu";

/** A typical account: one posting key, two apps already authorised (sorted, as the chain returns them). */
const typical: PostingAuthority = {
  weightThreshold: 1,
  keyAuths: [[K1, 1]],
  accountAuths: [
    ["ecency.app", 1],
    ["peakd.app", 1],
  ],
};

/** Multi-key with a higher threshold. */
const multiKey: PostingAuthority = {
  weightThreshold: 2,
  keyAuths: [
    [K2, 2],
    [K1, 1],
  ],
  accountAuths: [["leothreads", 1]],
};

function expectOnlyPosting(plan: ReturnType<typeof planAuthorityChange>) {
  if (plan.kind !== "update") throw new Error(`expected an update, got ${plan.kind}`);
  const [name, body] = plan.operation;
  expect(name).toBe("account_update2");
  expect(Object.keys(body).sort()).toEqual(["account", "extensions", "json_metadata", "posting", "posting_json_metadata"]);
  expect(body).not.toHaveProperty("owner");
  expect(body).not.toHaveProperty("active");
  expect(body).not.toHaveProperty("memo_key");
  expect(body.json_metadata).toBe("");
  expect(body.posting_json_metadata).toBe("");
  expect(body.extensions).toEqual([]);
  return body;
}

describe("planAuthorityChange: grant", () => {
  it("adds the app account with weight = threshold, sorted in, and preserves everything else exactly", () => {
    const body = expectOnlyPosting(planAuthorityChange("alice", typical, APP, "grant"));
    expect(body.account).toBe("alice");
    expect(body.posting).toEqual({
      weight_threshold: 1,
      key_auths: [[K1, 1]],
      account_auths: [
        ["ecency.app", 1],
        [APP, 1],
        ["peakd.app", 1],
      ],
    });
  });

  it("uses the posting threshold as the weight and keeps key order and weights of a multi-key authority", () => {
    const body = expectOnlyPosting(planAuthorityChange("carol", multiKey, APP, "grant"));
    expect(body.posting).toEqual({
      weight_threshold: 2,
      key_auths: [
        [K2, 2],
        [K1, 1],
      ],
      account_auths: [
        [APP, 2],
        ["leothreads", 1],
      ],
    });
  });

  it("sends nothing when the app account already signs alone (idempotent)", () => {
    const granted = { ...typical, accountAuths: [...typical.accountAuths, [APP, 1] as const] };
    expect(planAuthorityChange("alice", granted, APP, "grant")).toEqual({ kind: "unchanged" });
  });

  it("raises a listed but too light app account to the threshold instead of adding a second entry", () => {
    const light: PostingAuthority = { ...multiKey, accountAuths: [[APP, 1], ["leothreads", 1]] };
    const body = expectOnlyPosting(planAuthorityChange("carol", light, APP, "grant"));
    expect(body.posting.account_auths).toEqual([
      [APP, 2],
      ["leothreads", 1],
    ]);
  });

  it("works for an account with no account authorities at all", () => {
    const bare: PostingAuthority = { weightThreshold: 1, keyAuths: [[K1, 1]], accountAuths: [] };
    expect(expectOnlyPosting(planAuthorityChange("dave", bare, APP, "grant")).posting.account_auths).toEqual([[APP, 1]]);
  });

  it("refuses what the chain would reject", () => {
    const full: PostingAuthority = {
      weightThreshold: 1,
      keyAuths: [[K1, 1]],
      accountAuths: Array.from({ length: MAX_AUTHORITY_MEMBERSHIP - 1 }, (_, i) => [`app${String(i).padStart(2, "0")}`, 1] as const),
    };
    expect(planAuthorityChange("erin", full, APP, "grant")).toEqual({ kind: "refused", reason: "too-many-entries" });
    expect(planAuthorityChange("erin", { ...typical, weightThreshold: 70_000 }, APP, "grant")).toEqual({
      kind: "refused",
      reason: "threshold-too-high",
    });
    expect(planAuthorityChange("erin", { ...typical, weightThreshold: 0 }, APP, "grant")).toEqual({
      kind: "refused",
      reason: "invalid-authority",
    });
  });

  it("never mutates the authority it was given", () => {
    const frozen = structuredClone(typical);
    planAuthorityChange("alice", frozen, APP, "grant");
    expect(frozen).toEqual(typical);
  });
});

describe("planAuthorityChange: revoke", () => {
  const granted: PostingAuthority = {
    weightThreshold: 1,
    keyAuths: [[K1, 1]],
    accountAuths: [
      ["ecency.app", 1],
      [APP, 1],
      ["peakd.app", 1],
    ],
  };

  it("removes only the app account and preserves everything else exactly", () => {
    const body = expectOnlyPosting(planAuthorityChange("alice", granted, APP, "revoke"));
    expect(body.posting).toEqual({ weight_threshold: 1, key_auths: [[K1, 1]], account_auths: typical.accountAuths });
  });

  it("grant then revoke returns the original authority", () => {
    const grant = planAuthorityChange("alice", typical, APP, "grant");
    if (grant.kind !== "update") throw new Error("expected update");
    const after: PostingAuthority = {
      weightThreshold: grant.operation[1].posting.weight_threshold,
      keyAuths: grant.operation[1].posting.key_auths,
      accountAuths: grant.operation[1].posting.account_auths,
    };
    expect(hasAppAuthority(after, APP)).toBe(true);
    const revoke = planAuthorityChange("alice", after, APP, "revoke");
    if (revoke.kind !== "update") throw new Error("expected update");
    expect(revoke.operation[1].posting).toEqual({ weight_threshold: 1, key_auths: [[K1, 1]], account_auths: typical.accountAuths });
  });

  it("sends nothing when the app account is not listed (idempotent)", () => {
    expect(planAuthorityChange("alice", typical, APP, "revoke")).toEqual({ kind: "unchanged" });
  });

  it("refuses a revoke that would leave the posting authority unable to sign", () => {
    const onlyApp: PostingAuthority = { weightThreshold: 1, keyAuths: [], accountAuths: [[APP, 1]] };
    expect(planAuthorityChange("frank", onlyApp, APP, "revoke")).toEqual({ kind: "refused", reason: "would-lock-account" });
  });
});

describe("hasAppAuthority", () => {
  it("is true only when the app account's weight alone meets the threshold", () => {
    expect(hasAppAuthority(typical, APP)).toBe(false);
    expect(hasAppAuthority({ ...multiKey, accountAuths: [[APP, 2]] }, APP)).toBe(true);
    expect(hasAppAuthority({ ...multiKey, accountAuths: [[APP, 1]] }, APP)).toBe(false);
  });
});

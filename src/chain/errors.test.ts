import { describe, expect, it } from "vitest";

import { isDuplicateTransactionError, isMissingAuthorityError, isResourceCreditError } from "@/lib/hive-errors";

import { chainErrorFrom, chainErrorFromServer } from "./errors";

describe("chainErrorFrom", () => {
  it("maps Aioha's codes", () => {
    expect(chainErrorFrom({ errorCode: 4001, error: "x" })).toBe("cancelled");
    expect(chainErrorFrom({ errorCode: 4002, error: "x" })).toBe("timeout");
    expect(chainErrorFrom({ errorCode: 5001, error: "x" })).toBe("not-installed");
    expect(chainErrorFrom({ errorCode: 5900, error: "x" })).toBe("not-installed");
    expect(chainErrorFrom({ errorCode: 5901, error: "x" })).toBe("wrong-account");
    expect(chainErrorFrom({ errorCode: 4900, error: "Not logged in" })).toBe("not-connected");
    expect(chainErrorFrom({ errorCode: 4200, error: "Not implemented" })).toBe("unsupported");
    expect(chainErrorFrom({ errorCode: 5000, error: "boom" })).toBe("failed");
  });

  it("recognises Keychain's and HiveAuth's messages when there is no code", () => {
    expect(chainErrorFrom({ error: "Request was canceled by the user." })).toBe("cancelled");
    expect(chainErrorFrom({ error: "HiveAuth authentication request rejected" })).toBe("cancelled");
    expect(chainErrorFrom({ error: "HiveAuth authentication request expired" })).toBe("timeout");
    expect(chainErrorFrom({ error: "Keychain extension is not installed" })).toBe("not-installed");
    expect(chainErrorFrom({})).toBe("failed");
  });
});

describe("money refusals", () => {
  it("recognises insufficient funds and a missing key", () => {
    expect(chainErrorFrom({ errorCode: 5000, error: "Account does not have sufficient funds for transfer." })).toBe("insufficient-funds");
    expect(chainErrorFrom({ error: "Account does not have sufficient Hive Power for withdraw." })).toBe("insufficient-funds");
    expect(chainErrorFrom({ error: "Missing Active Authority alice" })).toBe("missing-authority");
    expect(chainErrorFrom({ error: "No active key found for this account" })).toBe("missing-authority");
  });
});

describe("chain refusals", () => {
  it("recognises the chain's RC refusals, from a wallet or a node", () => {
    for (const message of [
      "Account: alice has 1234 RC, needs 5678 RC. Please wait to transact, or power up HIVE.",
      "rc_plugin_exception: not enough RC mana",
      "Not enough Resource Credits",
      "not enough RC",
    ]) {
      expect(isResourceCreditError(message), message).toBe(true);
      expect(chainErrorFrom({ errorCode: 5000, error: message })).toBe("rc-exhausted");
    }
    expect(isResourceCreditError("Missing Posting Authority alice")).toBe(false);
    expect(isResourceCreditError("ARC welding")).toBe(false);
    expect(isMissingAuthorityError("Missing Posting Authority alice")).toBe(true);
    expect(isMissingAuthorityError("missing required active authority: Missing Active Authority alice")).toBe(true);
    expect(isDuplicateTransactionError("Duplicate transaction check failed")).toBe(true);
    expect(isDuplicateTransactionError("Missing Posting Authority")).toBe(false);
  });
});

describe("chainErrorFromServer", () => {
  it("keeps the codes the UI explains and folds the rest", () => {
    expect(chainErrorFromServer("rc-exhausted")).toBe("rc-exhausted");
    expect(chainErrorFromServer("authority-missing")).toBe("authority-missing");
    expect(chainErrorFromServer("rate-limited")).toBe("rate-limited");
    expect(chainErrorFromServer("server-signing-off")).toBe("server-signing-off");
    expect(chainErrorFromServer("not-linked")).toBe("server-signing-off");
    expect(chainErrorFromServer("unavailable")).toBe("failed");
  });
});

describe("root post refusals", () => {
  it("tells the 5-minute post rule and a taken permlink apart from the 3-second rule, from a wallet or the server", () => {
    expect(chainErrorFrom({ error: "You may only post once every 5 minutes." })).toBe("post-interval");
    expect(chainErrorFrom({ error: "You may only comment once every 3 seconds." })).toBe("too-soon");
    expect(chainErrorFrom({ error: "The parent of a comment cannot change." })).toBe("permlink-taken");
    expect(chainErrorFromServer("post-interval")).toBe("post-interval");
    expect(chainErrorFromServer("permlink-taken")).toBe("permlink-taken");
  });
});

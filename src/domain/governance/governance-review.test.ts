import { describe, expect, it } from "vitest";

import { proposalVoteOperation, witnessProxyOperation, witnessVoteOperation } from "./governance-operation";
import { governanceReviewOf } from "./governance-review";

const VALUES = { weeks: 13, days: 0 };

describe("governanceReviewOf: what the user confirms is read from the operation itself", () => {
  it("a witness vote and its removal", () => {
    expect(governanceReviewOf(witnessVoteOperation("alice", "gtg", true))).toEqual({
      action: "witness-vote",
      rows: [
        { label: "account", value: "@alice" },
        { label: "witness", value: "@gtg" },
      ],
      notes: ["witness-vote", "active-key"],
      values: VALUES,
    });
    expect(governanceReviewOf(witnessVoteOperation("alice", "gtg", false))).toMatchObject({ action: "witness-unvote", notes: ["witness-unvote", "active-key"] });
  });

  it("setting a proxy names it and says witness votes are cleared; clearing has no proxy row", () => {
    expect(governanceReviewOf(witnessProxyOperation("alice", "bob"))).toEqual({
      action: "witness-proxy",
      rows: [
        { label: "account", value: "@alice" },
        { label: "proxy", value: "@bob" },
      ],
      notes: ["proxy-set", "active-key"],
      values: VALUES,
    });
    expect(governanceReviewOf(witnessProxyOperation("alice", null))).toEqual({
      action: "witness-proxy-clear",
      rows: [{ label: "account", value: "@alice" }],
      notes: ["proxy-clear", "active-key"],
      values: VALUES,
    });
  });

  it("a proposal vote shows its id and, when known, its title", () => {
    expect(governanceReviewOf(proposalVoteOperation("alice", 12345, true), { proposalTitle: "Hive Keychain" })).toEqual({
      action: "proposal-vote",
      rows: [
        { label: "account", value: "@alice" },
        { label: "proposal", value: "#12345 Hive Keychain" },
      ],
      notes: ["proposal-vote", "active-key"],
      values: VALUES,
    });
    expect(governanceReviewOf(proposalVoteOperation("alice", 12345, false)).rows[1]).toEqual({ label: "proposal", value: "#12345" });
  });
});

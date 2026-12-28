import { describe, expect, it } from "vitest";

import { SIGNING_BUILDERS } from "@/domain/signing/signing";

import { proposalVoteOperation, witnessProxyOperation, witnessVoteOperation } from "./governance-operation";

describe("the governance operation builders: exact chain JSON", () => {
  it("account_witness_vote approves and removes", () => {
    expect(witnessVoteOperation("alice", "gtg", true)).toEqual(["account_witness_vote", { account: "alice", witness: "gtg", approve: true }]);
    expect(witnessVoteOperation("alice", "gtg", false)).toEqual(["account_witness_vote", { account: "alice", witness: "gtg", approve: false }]);
  });

  it("account_witness_proxy sets a proxy, and clears it with the empty name", () => {
    expect(witnessProxyOperation("alice", "bob")).toEqual(["account_witness_proxy", { account: "alice", proxy: "bob" }]);
    expect(witnessProxyOperation("alice", null)).toEqual(["account_witness_proxy", { account: "alice", proxy: "" }]);
  });

  it("update_proposal_votes carries one id, the approval and empty extensions", () => {
    expect(proposalVoteOperation("alice", 373, true)).toEqual(["update_proposal_votes", { voter: "alice", proposal_ids: [373], approve: true, extensions: [] }]);
    expect(proposalVoteOperation("alice", 0, false)).toEqual(["update_proposal_votes", { voter: "alice", proposal_ids: [0], approve: false, extensions: [] }]);
  });

  it("is never a server-signed posting action", () => {
    const actions = Object.keys(SIGNING_BUILDERS).map((name) => name.toLowerCase());
    for (const word of ["witness", "proxy", "proposal"]) expect(actions.some((name) => name.includes(word))).toBe(false);
  });
});

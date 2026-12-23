import { describe, expect, it } from "vitest";

import { voteRshares, rsharesToMilliHbd, type VotePower } from "./vote";
import { applyViewerVote, clickWeight, confirmVote, displayedVote, newVoteItem, rollBackVote, startVote } from "./vote-state";

const target = { author: "bob", permlink: "p" };
// 1e12 satoshis of mana: a full vote ≈ 2e10 rshares; 1e-12 HBD per rshare → ≈ 20 milli-HBD.
const power: VotePower = { upMana: 1e12, upMax: 1e12, downMana: 2.5e11, downMax: 2.5e11, rcPercent: 90, reserveRate: 10, hbdPerRshare: 1e-12, asOf: "" };
const fullVote = rsharesToMilliHbd(voteRshares(power, 10_000), power.hbdPerRshare);

describe("the vote badge's state machine", () => {
  it("starts with no vote and the page's payout; the viewer's vote arrives later", () => {
    const item = newVoteItem(target, 5_000);
    expect(displayedVote(item)).toEqual({ weight: 0, direction: null, payout: 5_000, estimated: false, countDelta: 0 });
    const known = applyViewerVote(item, { weight: 5_000, rshares: 1e10 });
    expect(displayedVote(known).direction).toBe("up");
    expect(applyViewerVote(item, null).known).toBeNull();
    expect(applyViewerVote(item, undefined)).toBe(item);
  });

  it("a click votes with the remembered weight, and a click on the pressed arrow removes the vote", () => {
    const item = newVoteItem(target, 0);
    expect(clickWeight(item, "up", 50)).toBe(5_000);
    expect(clickWeight(item, "down", 100)).toBe(-10_000);
    const voted = applyViewerVote(item, { weight: 5_000, rshares: 1 });
    expect(clickWeight(voted, "up", 50)).toBe(0);
    expect(clickWeight(voted, "down", 30)).toBe(-3_000);
  });

  it("shows the vote and the estimate at once, then keeps them when confirmed", () => {
    const sending = startVote(newVoteItem(target, 1_000), 10_000, power);
    expect(displayedVote(sending)).toEqual({ weight: 10_000, direction: "up", payout: 1_000 + fullVote, estimated: true, countDelta: 1 });
    expect(startVote(sending, -10_000, power)).toBe(sending); // one vote at a time
    const done = confirmVote(sending, power);
    expect(done.phase).toBe("idle");
    expect(done.known).toEqual({ weight: 10_000, rshares: voteRshares(power, 10_000) });
    expect(displayedVote(done).payout).toBe(1_000 + fullVote);
  });

  it("rolls back to the previous vote and payout on failure", () => {
    const before = applyViewerVote(newVoteItem(target, 1_000), { weight: 5_000, rshares: 1e10 });
    const sending = startVote(before, -10_000, power);
    expect(displayedVote(sending).direction).toBe("down");
    const back = rollBackVote(sending);
    expect(displayedVote(back)).toEqual(displayedVote(before));
    expect(rollBackVote(back)).toBe(back);
  });

  it("removing a vote takes its own value out of the payout, never below zero", () => {
    const voted = applyViewerVote(newVoteItem(target, 30), { weight: 10_000, rshares: 2e10 });
    const removing = startVote(voted, 0, power);
    expect(displayedVote(removing).payout).toBe(10); // 30 − 20
    const tiny = applyViewerVote(newVoteItem(target, 5), { weight: 10_000, rshares: 2e10 });
    expect(displayedVote(startVote(tiny, 0, power)).payout).toBe(0);
  });

  it("without voting power the vote still goes, without an estimate", () => {
    const sending = startVote(newVoteItem(target, 1_000), 10_000, null);
    expect(displayedVote(sending)).toMatchObject({ direction: "up", payout: 1_000, estimated: false });
  });

  it("ignores viewer state that arrives while a vote is in flight", () => {
    const sending = startVote(newVoteItem(target, 0), 10_000, power);
    expect(applyViewerVote(sending, null)).toBe(sending);
  });

  describe("the viewer's change to the vote count", () => {
    const target = { author: "bob", permlink: "p" };
    it("a new vote adds one at once, kept when confirmed, gone when rolled back", () => {
      const loaded = applyViewerVote(newVoteItem(target, 0), null);
      const sending = startVote(loaded, 5_000, null);
      expect(displayedVote(sending).countDelta).toBe(1);
      expect(displayedVote(confirmVote(sending, null)).countDelta).toBe(1);
      expect(displayedVote(rollBackVote(sending)).countDelta).toBe(0);
    });

    it("an earlier vote is already in the live count: changing its weight adds nothing, removing it takes one off", () => {
      const loaded = applyViewerVote(newVoteItem(target, 0), { weight: 10_000, rshares: 5 });
      expect(displayedVote(loaded).countDelta).toBe(0);
      expect(displayedVote(confirmVote(startVote(loaded, -5_000, null), null)).countDelta).toBe(0);
      const removed = confirmVote(startVote(loaded, 0, null), null);
      expect(displayedVote(removed).countDelta).toBe(-1);
      // A later viewer-state read does not move the baseline.
      expect(displayedVote(applyViewerVote(removed, null)).countDelta).toBe(-1);
    });
  });
});


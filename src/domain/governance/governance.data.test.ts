import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, updateTag: () => undefined }));
vi.mock("next/server", () => ({ connection: async () => undefined }));

import { assetSchema, unitsOf } from "@/domain/asset/asset";
import { formatAmount } from "@/domain/wallet/wallet";

import proposalsFixture from "./fixtures/proposals.json";
import witnessesFixture from "./fixtures/witnesses.json";
import { fundingOf, GOVERNANCE } from "./governance";
import { proposalRowSchema, toProposal, toWitness, witnessRowSchema } from "./governance.data";

/**
 * Real responses from api.hive.blog (2026-12-28), trimmed to the fields read (fixtures/). Expected
 * values were computed independently, with Python integer maths over the same JSON.
 */
const ratio = {
  fundUnits: assetSchema.parse(witnessesFixture.total_vesting_fund_hive).units,
  sharesUnits: assetSchema.parse(witnessesFixture.total_vesting_shares).units,
};
const head = witnessesFixture.head_block_number;
const rows = witnessesFixture.witnesses.map((row) => witnessRowSchema.parse(row));
const shown = (amount: { units: string; symbol: string }) => formatAmount(amount as Parameters<typeof formatAmount>[0], "en");

describe("toWitness", () => {
  const [ocd, emrebeyler, gtg] = rows.map((row, index) => toWitness(row, index + 1, head, ratio));

  it("converts approval votes (micro-VESTS) to HP through the one conversion, exactly", () => {
    expect(ocd.votesHp).toEqual({ units: "98733334303", symbol: "HP" });
    expect(gtg.votesHp.units).toBe("98124909774");
    expect(shown(ocd.votesHp)).toBe("98,733,334.303");
  });

  it("reads version, missed blocks, the last block's age and the price feed", () => {
    expect(ocd).toMatchObject({ rank: 1, version: "1.28.10", missedBlocks: 1453, lastBlockAgeSeconds: 54, status: "active" });
    expect(ocd.feed).toEqual({ price: { units: "27", symbol: "HBD" }, updatedAt: "2026-12-28T15:42:03.000Z" });
    expect(gtg.lastBlockAgeSeconds).toBe(117);
  });

  it("marks a witness with the null signing key as disabled (before inactive)", () => {
    expect(emrebeyler.status).toBe("disabled");
    expect(emrebeyler.lastBlockAgeSeconds).toBe(6_787_740);
  });

  it("turns a Hive post announcement into our own page, and keeps another site external", () => {
    expect(ocd.announcement).toMatchObject({ internal: true });
    expect(ocd.announcement?.href.startsWith("/@ocd/")).toBe(true);
    expect(gtg.announcement).toEqual({ href: "https://gtg.openhive.network/", label: "gtg.openhive.network", internal: false });
  });

  it("drops an announcement that is not a web address and a feed with no quote", () => {
    const odd = toWitness(witnessRowSchema.parse({ ...witnessesFixture.witnesses[2], url: "javascript:alert(1)", hbd_exchange_rate: { base: "0.000 HBD", quote: "0.000 HIVE" } }), null, head, ratio);
    expect(odd.announcement).toBeNull();
    expect(odd.feed).toBeNull();
    expect(odd.rank).toBeNull();
  });
});

describe("toProposal and the funding line", () => {
  const proposals = proposalsFixture.proposals.map((row) => proposalRowSchema.parse(row));
  const active = proposals.filter((row) => row.status === "active");
  // hive.fund held 23,236,824.483 HBD that day: the budget is 1% of it.
  const budget = BigInt(23_236_824_483) / GOVERNANCE.dailyBudgetDivider;
  const funding = fundingOf(
    active.map((row) => ({ id: row.id, dailyPayUnits: unitsOf(row.daily_pay), votes: BigInt(row.total_votes) })),
    GOVERNANCE.returnProposalId,
    budget,
  );
  const byId = new Map(proposals.map((row) => [row.id, toProposal(row, ratio, funding)]));

  it("maps pay, period, total and votes exactly", () => {
    expect(byId.get(373)).toMatchObject({
      title: "Hive Keychain Development Proposal 2026",
      postUrl: "/@keychain/hive-keychain-development-proposal-2026",
      dailyPay: { units: "540000", symbol: "HBD" },
      totalPay: { units: "197100000", symbol: "HBD" },
      votesHp: { units: "77103720114", symbol: "HP" },
      start: "2026-05-15T00:00:00.000Z",
      status: "active",
      isReturn: false,
      funding: "funded",
    });
    expect(byId.get(397)?.totalPay.units).toBe("59999795");
  });

  it("marks the return proposal as the line, and everything below it unfunded", () => {
    expect(budget).toBe(BigInt(232_368_244));
    expect(byId.get(0)).toMatchObject({ isReturn: true, funding: "unfunded", votesHp: { units: "42664029088" } });
    expect(byId.get(392)?.funding).toBe("funded");
    for (const id of [329, 331, 382, 371, 378, 383, 117, 116]) expect(byId.get(id)?.funding).toBe("unfunded");
  });

  it("gives upcoming proposals no funding state", () => {
    expect(byId.get(396)).toMatchObject({ status: "upcoming", funding: null });
  });
});

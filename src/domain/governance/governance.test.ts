import { describe, expect, it } from "vitest";

import {
  canVoteProposal,
  dailyBudgetOf,
  feedPrice,
  fundingOf,
  GOVERNANCE,
  groupProposals,
  lastBlockAge,
  lastBlockAt,
  missingVotedWitnesses,
  parseProposalCursor,
  parseProposalTab,
  parseWitnessCursor,
  proposalCursor,
  totalPayOf,
  votedWitnessRows,
  witnessCursor,
  witnessRowsOf,
  witnessStatus,
  witnessVoteBlock,
  witnessVotesLeft,
  withProposalVote,
  withProxy,
  withWitnessVote,
  type Proposal,
  type ViewerGovernance,
  type Witness,
} from "./governance";

const viewer = (overrides: Partial<ViewerGovernance> = {}): ViewerGovernance => ({ account: "alice", witnessVotes: [], proxy: null, proposalVotes: [], ...overrides });
const thirty = Array.from({ length: 30 }, (_, index) => `witness${String(index).padStart(2, "0")}`);
const units = (value: number) => BigInt(value);

describe("witness facts", () => {
  it("status: the null key is disabled, no block for 30 days is inactive", () => {
    expect(witnessStatus(GOVERNANCE.nullSigningKey, 10)).toBe("disabled");
    expect(witnessStatus("STM6abc", 30 * 86_400 + 1)).toBe("inactive");
    expect(witnessStatus("STM6abc", null)).toBe("inactive");
    expect(witnessStatus("STM6abc", 30 * 86_400)).toBe("active");
  });

  it("last block age is 3 s a block, null when it never produced one", () => {
    expect(lastBlockAge(100, 120)).toBe(60);
    expect(lastBlockAge(0, 120)).toBeNull();
    expect(lastBlockAge(130, 120)).toBe(0);
  });

  it("feed price is HBD per HIVE in milli-HBD, null without a quote", () => {
    expect(feedPrice(units(270), units(1000))).toEqual({ units: "270", symbol: "HBD" });
    expect(feedPrice(units(27), units(100))).toEqual({ units: "270", symbol: "HBD" });
    expect(feedPrice(units(1), units(0))).toBeNull();
  });

  it("cursors round-trip and refuse junk", () => {
    expect(parseWitnessCursor(witnessCursor(100, "gtg"))).toEqual({ rank: 100, account: "gtg" });
    expect(parseWitnessCursor("100~GTG")).toBeNull();
    expect(parseWitnessCursor("x~gtg")).toBeNull();
    expect(parseProposalCursor(proposalCursor("123137166098781757", 373))).toEqual({ votes: "123137166098781757", id: 373 });
    expect(parseProposalCursor("1~-2")).toBeNull();
  });

  it("an unknown tab is Active", () => {
    expect(parseProposalTab("expired")).toBe("expired");
    expect(parseProposalTab("nope")).toBe("active");
    expect(parseProposalTab(undefined)).toBe("active");
  });
});

describe("DHF maths", () => {
  it("total pay is the daily pay over the period, floored", () => {
    expect(totalPayOf(units(540_000), new Date("2026-05-15T00:00:00Z"), new Date("2027-05-15T00:00:00Z"))).toBe(units(197_100_000));
    expect(totalPayOf(units(1000), new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T12:00:00Z"))).toBe(units(500));
    expect(totalPayOf(units(1000), new Date("2026-01-02"), new Date("2026-01-01"))).toBe(units(0));
  });

  it("the daily budget is 1% of the treasury's HBD", () => {
    expect(dailyBudgetOf(units(23_236_824_483))).toBe(units(232_368_244));
  });

  const line = { id: 0, dailyPayUnits: units(240_000_000_000), votes: units(500) };

  it("pays in order of votes until the budget runs out, partial at the edge, nothing below the line", () => {
    const funding = fundingOf(
      [
        { id: 3, dailyPayUnits: units(600), votes: units(900) },
        { id: 7, dailyPayUnits: units(300), votes: units(800) },
        { id: 9, dailyPayUnits: units(300), votes: units(700) },
        { id: 11, dailyPayUnits: units(1), votes: units(600) },
        line,
        { id: 12, dailyPayUnits: units(1), votes: units(400) },
      ],
      0,
      units(1000),
    );
    expect(Object.fromEntries(funding)).toEqual({ 3: "funded", 7: "funded", 9: "partial", 11: "unfunded", 0: "unfunded", 12: "unfunded" });
  });

  it("breaks ties by id, and without a budget the line alone decides", () => {
    const funding = fundingOf(
      [{ id: 5, dailyPayUnits: units(10), votes: units(600) }, { id: 4, dailyPayUnits: units(10), votes: units(600) }, line, { id: 6, dailyPayUnits: units(1), votes: units(1) }],
      0,
      null,
    );
    expect(Object.fromEntries(funding)).toEqual({ 4: "funded", 5: "funded", 0: "unfunded", 6: "unfunded" });
    expect(Object.fromEntries(fundingOf([{ id: 5, dailyPayUnits: units(10), votes: units(600) }, { id: 4, dailyPayUnits: units(10), votes: units(600) }], 0, units(15)))).toEqual({ 4: "funded", 5: "partial" });
  });
});

describe("the viewer's votes: the chain's rules", () => {
  it("allows up to 30 witness votes; removing one is always allowed", () => {
    expect(witnessVoteBlock(viewer({ witnessVotes: thirty.slice(0, 29) }), "gtg")).toBeNull();
    expect(witnessVoteBlock(viewer({ witnessVotes: thirty }), "gtg")).toBe("limit");
    expect(witnessVoteBlock(viewer({ witnessVotes: thirty }), "witness05")).toBeNull();
    expect(witnessVotesLeft(viewer({ witnessVotes: thirty.slice(0, 28) }))).toBe(2);
    expect(witnessVotesLeft(viewer({ witnessVotes: thirty }))).toBe(0);
  });

  it("blocks every witness vote while a proxy is set", () => {
    expect(witnessVoteBlock(viewer({ proxy: "bob" }), "gtg")).toBe("proxy");
    expect(witnessVoteBlock(viewer({ proxy: "bob", witnessVotes: ["gtg"] }), "gtg")).toBe("proxy");
  });

  it("updates optimistically: votes sorted, a proxy clears witness votes, clearing it keeps none", () => {
    expect(withWitnessVote(viewer({ witnessVotes: ["gtg"] }), "blocktrades", true).witnessVotes).toEqual(["blocktrades", "gtg"]);
    expect(withWitnessVote(viewer({ witnessVotes: ["gtg"] }), "gtg", false).witnessVotes).toEqual([]);
    expect(withWitnessVote(viewer({ witnessVotes: ["gtg"] }), "gtg", true).witnessVotes).toEqual(["gtg"]);
    expect(withProxy(viewer({ witnessVotes: ["gtg"] }), "bob")).toMatchObject({ proxy: "bob", witnessVotes: [] });
    expect(withProxy(viewer({ proxy: "bob" }), null)).toMatchObject({ proxy: null, witnessVotes: [] });
    expect(withProposalVote(viewer({ proposalVotes: [5] }), 2, true).proposalVotes).toEqual([2, 5]);
    expect(withProposalVote(viewer({ proposalVotes: [5] }), 5, false).proposalVotes).toEqual([]);
  });
});

describe("lastBlockAt", () => {
  it("is the read time minus the age, null without a block", () => {
    expect(lastBlockAt("2026-12-28T16:06:12.000Z", 54)).toBe("2026-12-28T16:05:18.000Z");
    expect(lastBlockAt("2026-12-28T16:06:12.000Z", null)).toBeNull();
  });
});

describe("Your votes (the witness list's filter)", () => {
  const witness = (name: string, rank: number | null) => ({ rank, account: { name } }) as Witness;
  const page = (asOf: string, ...witnesses: Witness[]) => ({ witnesses, cursor: null, asOf });
  const loaded = witnessRowsOf([page("t1", witness("a", 1), witness("b", 2)), page("t2", witness("c", 101))]);

  it("keeps each row's page time", () => {
    expect(loaded.map(({ witness: w, asOf }) => `${w.account.name}@${asOf}`)).toEqual(["a@t1", "b@t1", "c@t2"]);
  });

  it("lists the voted witnesses the loaded rows lack, in the votes' order", () => {
    expect(missingVotedWitnesses(loaded, ["zed", "b", "old"])).toEqual(["zed", "old"]);
    expect(missingVotedWitnesses(loaded, ["a", "c"])).toEqual([]);
  });

  it("shows only voted witnesses, each once, by their real rank, the unranked last by name", () => {
    const extra = witnessRowsOf([page("t3", witness("deep", 412), witness("off", null), witness("b", 2)), page("t4", witness("alpha", null))]);
    const rows = votedWitnessRows([...loaded, ...extra], ["off", "deep", "c", "alpha", "b", "missing"]);
    expect(rows.map(({ witness: w }) => [w.account.name, w.rank])).toEqual([
      ["b", 2],
      ["c", 101],
      ["deep", 412],
      ["alpha", null],
      ["off", null],
    ]);
    // The list's own row wins over a later copy.
    expect(rows[0].asOf).toBe("t1");
  });

  it("a removed vote leaves the rows at once; no votes, no rows", () => {
    expect(votedWitnessRows(loaded, ["a", "b"]).map(({ witness: w }) => w.account.name)).toEqual(["a", "b"]);
    expect(votedWitnessRows(loaded, withWitnessVote(viewer({ witnessVotes: ["a", "b"] }), "a", false).witnessVotes).map(({ witness: w }) => w.account.name)).toEqual(["b"]);
    expect(votedWitnessRows(loaded, [])).toEqual([]);
  });
});

describe("proposals that can be voted on, and a profile's groups", () => {
  const proposal = (id: number, status: Proposal["status"], end = "2027-01-01T00:00:00.000Z") => ({ id, status, end }) as Proposal;

  it("active and upcoming proposals take a vote; an ended one does not", () => {
    expect(canVoteProposal(proposal(1, "active"))).toBe(true);
    expect(canVoteProposal(proposal(2, "upcoming"))).toBe(true);
    expect(canVoteProposal(proposal(3, "expired"))).toBe(false);
  });

  it("current: active then upcoming, newest first, the return proposal included; past: latest end first", () => {
    const { current, past } = groupProposals([
      proposal(10, "expired", "2025-03-01T00:00:00.000Z"),
      proposal(396, "upcoming"),
      proposal(0, "active"),
      proposal(373, "active"),
      proposal(12, "expired", "2026-06-01T00:00:00.000Z"),
      proposal(395, "upcoming"),
      proposal(11, "expired", "2026-06-01T00:00:00.000Z"),
    ]);
    expect(current.map((p) => p.id)).toEqual([373, 0, 396, 395]);
    expect(past.map((p) => p.id)).toEqual([12, 11, 10]);
  });

  it("an empty group is empty", () => {
    expect(groupProposals([proposal(1, "active")]).past).toEqual([]);
    expect(groupProposals([proposal(2, "expired")]).current).toEqual([]);
  });
});

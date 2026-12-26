import { describe, expect, it } from "vitest";

import { crossPostInputSchema, crossPostOf, crossPostOperations, crossPostProblem, crossPostTargetProblem, type CrossPostOriginalFacts } from "./cross-post";

const input = { author: "bob", permlink: "my-trip", title: " My trip ", community: "hive-222", message: "  Worth a read \n" };

describe("crossPostInputSchema", () => {
  it("trims the title and the message", () => {
    expect(crossPostInputSchema.parse(input)).toEqual({ ...input, title: "My trip", message: "Worth a read" });
  });

  it.each([
    ["a tag as community", { ...input, community: "travel" }],
    ["a blank title", { ...input, title: "  " }],
    ["a long message", { ...input, message: "x".repeat(501) }],
    ["a bad author", { ...input, author: "B" }],
    ["a permlink too long once derived", { ...input, permlink: "a".repeat(250) }],
  ])("refuses %s", (_, value) => {
    expect(crossPostInputSchema.safeParse(value).success).toBe(false);
  });
});

describe("crossPostOperations", () => {
  it("builds the root post in the community and the declined payout, without a message too", () => {
    const [[, comment], [, options]] = crossPostOperations("alice", crossPostInputSchema.parse({ ...input, message: "" }), "app/1");
    expect(comment).toMatchObject({ parent_author: "", parent_permlink: "hive-222", permlink: "my-trip-hive-222", title: "My trip" });
    expect((comment as { body: string }).body).toBe("This is a cross post of [@bob/my-trip](/@bob/my-trip) by @alice.");
    expect(options).toMatchObject({ max_accepted_payout: "0.000 HBD", allow_curation_rewards: false, extensions: [] });
  });
});

describe("crossPostOf", () => {
  it("reads ours, Ecency's and PeakD's metadata", () => {
    expect(crossPostOf({ metadata: { app: "ecency/4", tags: ["cross-post"], original_author: "sodom-lv", original_permlink: "splinterlands-2026" }, body: "" })).toEqual({
      author: "sodom-lv",
      permlink: "splinterlands-2026",
    });
    expect(crossPostOf({ metadata: { app: "peakd", image: [], tags: ["cross-post"], original_author: "bartman67", original_permlink: "the-societe" }, body: "x" })).toEqual({
      author: "bartman67",
      permlink: "the-societe",
    });
  });

  it("reads the body's lead line as condenser does (PeakD's link form too)", () => {
    expect(crossPostOf({ metadata: {}, body: "This is a cross post of [@bartman67/the-societe](/art/@bartman67/the-societe) by @bartman67.<br><br>Hi" })).toEqual({
      author: "bartman67",
      permlink: "the-societe",
    });
  });

  it("is null for ordinary posts, untagged keys and invalid names", () => {
    expect(crossPostOf({ metadata: { tags: ["travel"] }, body: "Hello" })).toBeNull();
    expect(crossPostOf({ metadata: { tags: ["travel"], original_author: "bob", original_permlink: "p" }, body: "Hello" })).toBeNull();
    expect(crossPostOf({ metadata: { tags: ["cross-post"], original_author: "B!", original_permlink: "p" }, body: "Hello" })).toBeNull();
    expect(crossPostOf({ metadata: null, body: "I wrote: This is a cross post of [@bob/p]" })).toBeNull();
  });
});

describe("crossPostProblem", () => {
  const original: CrossPostOriginalFacts = { isRoot: true, hidden: false, isCrossPost: false, community: "hive-111", title: "My trip" };
  const open = { type: 1, role: null };
  const target = { community: "hive-222", title: "My trip" };

  it("allows a visible root post into another open community, once", () => {
    expect(crossPostProblem(target, original, open, false)).toBeNull();
    expect(crossPostProblem(target, { ...original, community: null }, { type: 2, role: 2 }, false)).toBeNull();
  });

  it.each([
    ["not-found", null, open, false],
    ["not-root", { ...original, isRoot: false }, open, false],
    ["is-cross-post", { ...original, isCrossPost: true }, open, false],
    ["hidden", { ...original, hidden: true }, open, false],
    ["same-community", { ...original, community: "hive-222" }, open, false],
    ["changed", { ...original, title: "Edited" }, open, false],
    ["community-not-found", original, null, false],
    ["muted", original, { type: 1, role: -2 }, false],
    ["members-only", original, { type: 3, role: 0 }, false],
    ["unavailable", original, open, "unknown"],
    ["already-cross-posted", original, open, true],
  ] as const)("says %s", (problem, facts, community, exists) => {
    expect(crossPostProblem(target, facts, community, exists)).toBe(problem);
  });

  it("mirrors the same-community rule for the dialog", () => {
    expect(crossPostTargetProblem("hive-222", "hive-222")).toBe("same-community");
    expect(crossPostTargetProblem(null, "hive-222")).toBeNull();
  });
});

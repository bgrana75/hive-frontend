import { describe, expect, it } from "vitest";

import { SNAP_COMPOSE_CONTAINER } from "@/config/snaps";
import { SNAP_CONTAINERS } from "@/domain/content/content";

import {
  decodeSnapCursor,
  displayedSnapBody,
  encodeSnapCursor,
  isAutoThread,
  pendingSnapSummary,
  SNAP_APPS,
  SNAP_MAX_LENGTH,
  snapInputSchema,
  snapLength,
  snapOperation,
  snapSourceOf,
} from "./snap";

const input = {
  container: "peak.snaps",
  containerPermlink: "snap-container-1797900480",
  permlink: "re-peak-snaps-mjq3k2x1b4zq",
  body: "Clouds today #photography @alice\n\n![sky](https://images.hive.blog/DQmX/sky.jpg)",
};

describe("containers", () => {
  it("names the app of every container, and the compose container is one of them", () => {
    for (const container of SNAP_CONTAINERS) expect(SNAP_APPS[container]?.name).toBeTruthy();
    expect(SNAP_CONTAINERS).toContain(SNAP_COMPOSE_CONTAINER);
  });

  it("the via badge says the app's name, or the account for a container we do not know", () => {
    expect(snapSourceOf("ecency.waves")).toEqual({ container: "ecency.waves", app: "Waves" });
    expect(snapSourceOf("someone.new")).toEqual({ container: "someone.new", app: "someone.new" });
  });

  it("Sportsbites match threads are auto-generated; its daily thread is not", () => {
    expect(isAutoThread("sportsbites", "match-thread-401910170")).toBe(true);
    expect(isAutoThread("sportsbites", "sportsbites-daily-2026-12-23")).toBe(false);
    expect(isAutoThread("peak.snaps", "match-thread-1")).toBe(false);
  });
});

describe("displayedSnapBody (trailing hashtags)", () => {
  it.each([
    ["Have a lovely Wednesday. Good morning. \n#ecency #waves", "Have a lovely Wednesday. Good morning."],
    ["Finish this sentence.\n\n#waves", "Finish this sentence."],
    ["Line one\n#a #b\n#c", "Line one"],
    ["Good morning #hive #life", "Good morning"],
    ["I love #hive", "I love #hive"],
    ["#ecencyadvent I opened door 23\n\nhttps://ecency.com/advent", "#ecencyadvent I opened door 23\n\nhttps://ecency.com/advent"],
    ["Tags inside #one #two then text", "Tags inside #one #two then text"],
    ["#only #tags", "#only #tags"],
    ["Price is #1 today", "Price is #1 today"],
  ])("%j → %j", (body, shown) => {
    expect(displayedSnapBody(body)).toBe(shown);
  });
});

describe("writing a snap", () => {
  it("counts characters without pictures, in code points", () => {
    expect(snapLength("héllo 👋")).toBe(7);
    expect(snapLength("hi ![x](https://images.hive.blog/a.png) https://files.example/b.jpg")).toBe(2);
    expect(snapLength(input.body)).toBe("Clouds today #photography @alice".length);
  });

  it("accepts a valid snap and refuses other containers, bad permlinks, empty and over-long text", () => {
    expect(snapInputSchema.safeParse(input).success).toBe(true);
    expect(snapInputSchema.safeParse({ ...input, body: "x".repeat(SNAP_MAX_LENGTH) }).success).toBe(true);
    for (const bad of [
      { ...input, container: "bob" },
      { ...input, permlink: "Re_Bad" },
      { ...input, containerPermlink: "" },
      { ...input, body: "   " },
      { ...input, body: "x".repeat(SNAP_MAX_LENGTH + 1) },
    ]) {
      expect(snapInputSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("builds a reply to the container post with the container app's tags first", () => {
    const operation = snapOperation("alice", input, "hivebr.app/0.1");
    expect(operation[0]).toBe("comment");
    const { json_metadata: metadata, ...rest } = operation[1];
    expect(rest).toEqual({
      parent_author: "peak.snaps",
      parent_permlink: "snap-container-1797900480",
      author: "alice",
      permlink: "re-peak-snaps-mjq3k2x1b4zq",
      title: "",
      body: input.body,
    });
    expect(JSON.parse(metadata)).toEqual({
      app: "hivebr.app/0.1",
      format: "markdown",
      tags: ["snaps", "photography"],
      users: ["alice"],
      image: ["https://images.hive.blog/DQmX/sky.jpg"],
    });
  });

  it("the viewer's pending snap is a SnapSummary with a negative id and its own URL", () => {
    const now = new Date("2026-12-23T10:00:00Z");
    const snap = pendingSnapSummary({ author: "alice", permlink: "re-peak-snaps-x", container: "peak.snaps", bodyHtml: "" }, now);
    expect(snap).toMatchObject({ id: -now.getTime(), url: "/@alice/re-peak-snaps-x", source: { app: "Snaps" }, replyCount: 0, likeCount: 0 });
    expect(snap.payout.paidOut).toBe(false);
  });
});

describe("timeline cursor", () => {
  it("round-trips, and anything malformed is the first page", () => {
    const cursor = { createdAt: "2026-12-23T10:00:00.000Z", id: 42 };
    expect(decodeSnapCursor(encodeSnapCursor(cursor))).toEqual(cursor);
    for (const bad of [null, "", "not-base64!", encodeSnapCursor({ createdAt: "yesterday", id: 1 } as never), "x".repeat(500)]) {
      expect(decodeSnapCursor(bad)).toBeNull();
    }
  });
});

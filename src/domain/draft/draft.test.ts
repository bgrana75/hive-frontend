import { describe, expect, it } from "vitest";

import { MAX_COMMENT_BODY_BYTES } from "@/domain/comment/comment-operation";

import { draftContentSchema, draftSummaryOf, isBlankDraft, reconcileDrafts, saveDraftInputSchema, type DraftContent, type TimedDraft } from "./draft";

/** Drafts' pure rules: the input limits, blank drafts, the list row, and which copy wins. */

const content = (change: Partial<DraftContent> = {}): DraftContent => ({ title: "Trip", body: "Day one", tags: ["travel"], community: null, cover: null, showOnBlog: true, ...change });
const timed = (editedAt: number, change: Partial<DraftContent> = {}): TimedDraft => ({ ...content(change), editedAt });
const ID = "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10";

describe("limits", () => {
  it("takes a body up to the post body cap and no more", () => {
    expect(draftContentSchema.safeParse(content({ body: "a".repeat(MAX_COMMENT_BODY_BYTES) })).success).toBe(true);
    expect(draftContentSchema.safeParse(content({ body: "a".repeat(MAX_COMMENT_BODY_BYTES + 1) })).success).toBe(false);
  });

  it("refuses too many tags, a community that is not hive-NNN, and an id that is not a UUID", () => {
    expect(draftContentSchema.safeParse(content({ tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).success).toBe(false);
    expect(draftContentSchema.safeParse(content({ community: { name: "travel", title: "Travel" } })).success).toBe(false);
    expect(saveDraftInputSchema.safeParse({ ...content(), id: "not-a-uuid", kind: "draft", name: null }).success).toBe(false);
    expect(saveDraftInputSchema.safeParse({ ...content(), id: ID, kind: "draft", name: null }).success).toBe(true);
  });
});

describe("isBlankDraft", () => {
  it("is blank with no title, body or tags, whatever the community or options", () => {
    expect(isBlankDraft(content({ title: " ", body: "\n", tags: [], community: { name: "hive-1", title: "One" } }))).toBe(true);
    expect(isBlankDraft(content({ title: "", body: "", tags: ["x"] }))).toBe(false);
  });
});

describe("draftSummaryOf", () => {
  const draft = { ...content(), id: ID, kind: "draft" as const, name: null, updatedAt: "2026-12-28T10:00:00.000Z" };

  it("shows the title, else the body's first words, and counts the words", () => {
    expect(draftSummaryOf(draft)).toMatchObject({ label: "Trip", words: 2, community: null });
    expect(draftSummaryOf({ ...draft, title: "", body: "**Hello** there, world" }).label).toBe("Hello there, world");
    expect(draftSummaryOf({ ...draft, title: "", body: "" }).label).toBe("");
  });

  it("carries the community as a ref", () => {
    expect(draftSummaryOf({ ...draft, community: { name: "hive-193552", title: "Travel Hive" } }).community).toMatchObject({ name: "hive-193552", title: "Travel Hive" });
  });
});

describe("reconcileDrafts", () => {
  it("equal copies keep the server's, nothing else to keep", () => {
    expect(reconcileDrafts(timed(5), timed(9))).toEqual({ keep: "server", other: null });
  });

  it("the last edited wins", () => {
    expect(reconcileDrafts(timed(10, { body: "newer" }), timed(5)).keep).toBe("device");
    expect(reconcileDrafts(timed(5, { body: "older" }), timed(10)).keep).toBe("server");
  });

  it("never drops the losing text: it comes back to be kept as its own draft", () => {
    const device = timed(5, { body: "written offline" });
    expect(reconcileDrafts(device, timed(10, { body: "written elsewhere" }))).toEqual({ keep: "server", other: device });
  });

  it("a blank losing copy is not worth keeping", () => {
    expect(reconcileDrafts(timed(10), timed(5, { title: "", body: "", tags: [] }))).toEqual({ keep: "device", other: null });
  });

  it("a tie goes to the server (the device copy is kept apart)", () => {
    const device = timed(7, { body: "a" });
    expect(reconcileDrafts(device, timed(7, { body: "b" }))).toEqual({ keep: "server", other: device });
  });
});

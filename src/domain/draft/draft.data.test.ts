import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeDb, type FakeDb } from "@/test/fake-db";

import { DRAFT_LIMITS, type SaveDraftInput } from "./draft";

/** The drafts DAL on the fake DB: saves by (account, id), the caps, owner-only reads and deletes, the list order. */

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/server/db", () => ({ getDb: () => state.db, isDbConfigured: () => true }));

const { deleteDraft, getDraft, listDrafts, renameTemplate, saveDraft } = await import("./draft.data");

let db: FakeDb;
beforeEach(() => {
  db = createFakeDb();
  state.db = db;
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const input = (n: number, change: Partial<SaveDraftInput> = {}): SaveDraftInput => ({
  id: uuid(n),
  kind: "draft",
  name: null,
  title: `Draft ${n}`,
  body: "Some words here",
  tags: ["travel"],
  community: { name: "hive-193552", title: "Travel Hive" },
  cover: null,
  showOnBlog: false,
  ...change,
});
const at = (minute: number) => new Date(Date.UTC(2026, 11, 28, 10, minute));

describe("saveDraft", () => {
  it("creates, then updates the same draft by its id", async () => {
    expect(await saveDraft("alice", input(1), at(0))).toEqual({ status: "saved", updatedAt: at(0).toISOString() });
    await saveDraft("alice", input(1, { title: "Renamed", body: "More" }), at(1));
    expect(await getDraft("alice", uuid(1))).toMatchObject({ title: "Renamed", body: "More", community: { name: "hive-193552", title: "Travel Hive" }, updatedAt: at(1).toISOString() });
    expect(await listDrafts("alice", "draft")).toHaveLength(1);
  });

  it("refuses a new draft past the cap, but still saves one that exists", async () => {
    for (let n = 0; n < DRAFT_LIMITS.draft; n++) await saveDraft("alice", input(n), at(0));
    expect(await saveDraft("alice", input(999), at(1))).toEqual({ status: "full", limit: DRAFT_LIMITS.draft });
    expect((await saveDraft("alice", input(3, { body: "edited" }), at(1))).status).toBe("saved");
    // Another account's cap is its own.
    expect((await saveDraft("bob", input(999), at(1))).status).toBe("saved");
  });

  it("caps templates on their own (drafts do not count)", async () => {
    for (let n = 0; n < DRAFT_LIMITS.template; n++) await saveDraft("alice", input(n, { kind: "template", name: `T${n}` }), at(0));
    expect(await saveDraft("alice", input(500, { kind: "template", name: "One more" }), at(1))).toEqual({ status: "full", limit: DRAFT_LIMITS.template });
    expect((await saveDraft("alice", input(501), at(1))).status).toBe("saved");
  });

  it("refuses to turn a draft into a template by its id", async () => {
    await saveDraft("alice", input(1), at(0));
    expect(await saveDraft("alice", input(1, { kind: "template", name: "Weekly" }), at(1))).toEqual({ status: "invalid" });
  });
});

describe("owner only", () => {
  it("another account's id reads nothing, deletes nothing and is never overwritten", async () => {
    await saveDraft("alice", input(1), at(0));
    expect(await getDraft("bob", uuid(1))).toBeNull();
    await deleteDraft("bob", uuid(1));
    expect(await getDraft("alice", uuid(1))).not.toBeNull();
    await saveDraft("bob", input(1, { title: "Bob's" }), at(1));
    expect((await getDraft("alice", uuid(1)))?.title).toBe("Draft 1");
    expect((await getDraft("bob", uuid(1)))?.title).toBe("Bob's");
  });

  it("deletes the owner's draft", async () => {
    await saveDraft("alice", input(1), at(0));
    await deleteDraft("alice", uuid(1));
    expect(await getDraft("alice", uuid(1))).toBeNull();
  });
});

describe("listDrafts", () => {
  it("lists one kind, last edited first, as list rows", async () => {
    await saveDraft("alice", input(1), at(0));
    await saveDraft("alice", input(2, { title: "" }), at(5));
    await saveDraft("alice", input(3, { kind: "template", name: "Weekly" }), at(9));
    const rows = await listDrafts("alice", "draft");
    expect(rows.map((row) => row.id)).toEqual([uuid(2), uuid(1)]);
    expect(rows[0]).toMatchObject({ label: "Some words here", words: 3, community: { name: "hive-193552" } });
  });
});

describe("renameTemplate", () => {
  it("renames a template, never a draft", async () => {
    await saveDraft("alice", input(1, { kind: "template", name: "Weekly" }), at(0));
    await saveDraft("alice", input(2), at(0));
    expect(await renameTemplate("alice", uuid(1), "Monthly")).toBe(true);
    expect((await getDraft("alice", uuid(1)))?.name).toBe("Monthly");
    expect(await renameTemplate("alice", uuid(2), "Nope")).toBe(false);
    expect(await renameTemplate("bob", uuid(1), "Nope")).toBe(false);
  });
});

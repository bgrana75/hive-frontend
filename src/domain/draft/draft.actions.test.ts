import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/** The drafts' Server Actions: input checked, origin and session first, the session's account (never the input's), rate-limited, errors as codes. */

const m = vi.hoisted(() => ({ auth: null as unknown, allowed: true, buckets: [] as string[], save: vi.fn(), get: vi.fn(), list: vi.fn(), remove: vi.fn(), rename: vi.fn() }));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: async () => m.auth }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({
  hitRateLimit: async (bucket: string) => {
    m.buckets.push(bucket);
    return { allowed: m.allowed };
  },
}));
vi.mock("./draft.data", () => ({ saveDraft: m.save, getDraft: m.get, listDrafts: m.list, deleteDraft: m.remove, renameTemplate: m.rename }));

const { deleteDraftAction, loadDraft, loadDraftList, renameTemplateAction, saveDraftAction } = await import("./draft.actions");

const ID = "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10";
const input = { id: ID, kind: "draft", name: null, title: "T", body: "B", tags: [], community: null, cover: null, showOnBlog: true, account: "mallory" };

beforeEach(() => {
  m.auth = { ok: true, session: testSession("me") };
  m.allowed = true;
  m.buckets = [];
  for (const fn of [m.save, m.get, m.list, m.remove, m.rename]) fn.mockReset();
});

describe("saveDraftAction", () => {
  it("saves for the session's account, whatever the input says", async () => {
    m.save.mockResolvedValue({ status: "saved", updatedAt: "2026-12-28T10:00:00.000Z" });
    expect(await saveDraftAction(input)).toEqual({ success: true, data: { updatedAt: "2026-12-28T10:00:00.000Z" } });
    expect(m.save.mock.calls[0][0]).toBe("me");
    expect(m.save.mock.calls[0][1]).not.toHaveProperty("account");
    expect(m.buckets).toEqual(["draftWrite"]);
  });

  it("says when the list is full", async () => {
    m.save.mockResolvedValue({ status: "full", limit: 50 });
    expect(await saveDraftAction(input)).toEqual({ success: false, error: "full" });
  });

  it("refuses bad input, no session, too many saves; a failure is a code, never a throw", async () => {
    expect(await saveDraftAction({ ...input, id: "x" })).toEqual({ success: false, error: "invalid-input" });
    m.auth = { ok: false, error: "not-logged-in" };
    expect(await saveDraftAction(input)).toEqual({ success: false, error: "not-logged-in" });
    m.auth = { ok: true, session: testSession("me") };
    m.allowed = false;
    expect(await saveDraftAction(input)).toEqual({ success: false, error: "rate-limited" });
    expect(m.save).not.toHaveBeenCalled();
    m.allowed = true;
    m.save.mockRejectedValue(new Error("db down"));
    expect(await saveDraftAction(input)).toEqual({ success: false, error: "failed" });
  });
});

describe("the other actions", () => {
  it("read, list, delete and rename for the session's account only", async () => {
    m.get.mockResolvedValue(null);
    m.list.mockResolvedValue([]);
    m.rename.mockResolvedValue(false);
    expect(await loadDraft(ID)).toEqual({ success: true, data: null });
    expect(m.get).toHaveBeenCalledWith("me", ID);
    expect(await loadDraftList("template")).toEqual({ success: true, data: [] });
    expect(m.list).toHaveBeenCalledWith("me", "template");
    expect(await deleteDraftAction(ID)).toEqual({ success: true, data: undefined });
    expect(m.remove).toHaveBeenCalledWith("me", ID);
    expect(await renameTemplateAction({ id: ID, name: "  New  " })).toEqual({ success: false, error: "not-found" });
    expect(m.rename).toHaveBeenCalledWith("me", ID, "New");
    expect(await loadDraftList("other")).toEqual({ success: false, error: "invalid-input" });
    expect(m.buckets).toEqual(["draftRead", "draftRead", "draftWrite", "draftWrite"]);
  });
});

// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Draft } from "@/domain/draft/draft";

import { currentDraftId, readDeviceCopy, setCurrentDraftId, writeDeviceCopy } from "./draft-device-store";
import { useSyncedPostDraft, type DraftServer, type PostDraft } from "./use-post-draft";

/**
 * A new post's synced draft: the device copy at every change, the debounced save and its status,
 * resuming, reconciling with the server's copy (the last edited wins; the other text is kept as its
 * own draft), device copies the server never got, emptying a saved draft, and New post.
 */

vi.mock("@/domain/draft/draft.actions", () => ({ saveDraftAction: vi.fn(), loadDraft: vi.fn(), deleteDraftAction: vi.fn(), loadDraftList: vi.fn() }));

const BLANK: PostDraft = { title: "", body: "", tags: [], community: null, cover: null, showOnBlog: true };
const ID = "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10";
/** A recent time (device copies older than 30 days are dropped). */
const T0 = Date.now() - 60_000;

function fakeServer(remote: Draft | null = null) {
  const saved: Record<string, unknown>[] = [];
  const server = {
    save: vi.fn(async (input: unknown) => {
      saved.push(input as Record<string, unknown>);
      return { success: true as const, data: { updatedAt: new Date().toISOString() } };
    }),
    load: vi.fn(async () => ({ success: true as const, data: remote })),
    remove: vi.fn(async () => ({ success: true as const, data: undefined })),
    list: vi.fn(async () => ({ success: true as const, data: [] })),
  };
  return { server: server as unknown as DraftServer & typeof server, saved };
}

const remoteDraft = (change: Partial<Draft>): Draft => ({ ...BLANK, id: ID, kind: "draft", name: null, title: "Server", body: "Server text", updatedAt: new Date(T0 + 1_000).toISOString(), ...change });

beforeEach(() => {
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("auto-save", () => {
  it("keeps every change on the device at once and saves ~2 s after typing stops, then says Saved", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { server, saved } = fakeServer();
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    expect(result.current.status).toBe("idle");
    act(() => result.current.update({ title: "Hello" }));
    expect(readDeviceCopy("alice", result.current.id)?.content.title).toBe("Hello");
    act(() => result.current.update({ body: "World" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)));
    expect(saved).toHaveLength(0);
    await act(async () => void (await vi.advanceTimersByTimeAsync(600)));
    await waitFor(() => expect(result.current.status).toBe("saved"));
    expect(saved).toMatchObject([{ id: result.current.id, kind: "draft", title: "Hello", body: "World" }]);
    expect(readDeviceCopy("alice", result.current.id)?.savedAt).not.toBeNull();
  });

  it("flush saves at once (leaving a field, hiding the page)", async () => {
    const { server, saved } = fakeServer();
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    act(() => result.current.update({ title: "Now" }));
    act(() => result.current.flush());
    await waitFor(() => expect(saved).toHaveLength(1));
  });

  it("a refused save keeps the draft on the device and says so; a full list says that", async () => {
    const { server } = fakeServer();
    server.save.mockResolvedValueOnce({ success: false, error: "failed" } as never).mockResolvedValueOnce({ success: false, error: "full" } as never);
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    act(() => result.current.update({ title: "Kept" }));
    await act(async () => result.current.flush());
    await waitFor(() => expect(result.current.status).toBe("device"));
    expect(readDeviceCopy("alice", result.current.id)).toMatchObject({ content: { title: "Kept" }, savedAt: null });
    act(() => result.current.update({ title: "Kept 2" }));
    act(() => result.current.flush());
    await waitFor(() => expect(result.current.status).toBe("full"));
  });

  it("emptying a saved draft deletes its server copy", async () => {
    const { server } = fakeServer();
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    act(() => result.current.update({ title: "Soon gone" }));
    act(() => result.current.flush());
    await waitFor(() => expect(result.current.status).toBe("saved"));
    act(() => result.current.update({ title: "" }));
    act(() => result.current.flush());
    await waitFor(() => expect(server.remove).toHaveBeenCalledWith(result.current.id));
    expect(result.current.status).toBe("idle");
  });
});

describe("opening", () => {
  it("resumes the draft this device was on, and the server's newer copy wins without dropping the device's text", async () => {
    setCurrentDraftId("alice", ID);
    writeDeviceCopy("alice", { id: ID, content: { ...BLANK, title: "Device", body: "Device text" }, editedAt: T0 + 500, savedAt: null });
    const { server, saved } = fakeServer(remoteDraft({}));
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    expect(result.current.restored).toBe(true);
    await waitFor(() => expect(result.current.draft.title).toBe("Server"));
    await waitFor(() => expect(result.current.keptCopy).toBe(true));
    // The device's version went to the server as a draft of its own.
    expect(saved).toMatchObject([{ title: "Device", body: "Device text" }]);
    expect(saved[0].id).not.toBe(ID);
  });

  it("the device's newer copy wins and is saved over the server's", async () => {
    setCurrentDraftId("alice", ID);
    writeDeviceCopy("alice", { id: ID, content: { ...BLANK, title: "Device", body: "Newer" }, editedAt: T0 + 5_000, savedAt: null });
    const { server, saved } = fakeServer(remoteDraft({}));
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    await waitFor(() => expect(saved.some((input) => input.id === ID && input.body === "Newer")).toBe(true));
    expect(result.current.draft.body).toBe("Newer");
    // The server's older text was different: kept as its own draft.
    expect(saved.some((input) => input.id !== ID && input.body === "Server text")).toBe(true);
  });

  it("sends other device copies the server never got", async () => {
    writeDeviceCopy("alice", { id: "11111111-1111-4111-8111-111111111111", content: { ...BLANK, title: "Written offline" }, editedAt: Date.now(), savedAt: null });
    const { server, saved } = fakeServer();
    renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    await waitFor(() => expect(saved).toMatchObject([{ title: "Written offline" }]));
  });

  it("a template starts a new draft with its fields, saved only from the first change", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { server, saved } = fakeServer();
    const template = remoteDraft({ kind: "template", name: "Weekly", title: "Week #", body: "## Photos" });
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, open: template, server }));
    expect(result.current.id).not.toBe(ID);
    expect(result.current.draft).toMatchObject({ title: "Week #", body: "## Photos" });
    expect(result.current.status).toBe("idle");
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
    expect(saved).toHaveLength(0);
    expect(server.load).not.toHaveBeenCalled();
    act(() => result.current.update({ title: "Week 52" }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_100)));
    await waitFor(() => expect(saved).toMatchObject([{ id: result.current.id, kind: "draft", title: "Week 52", body: "## Photos" }]));
  });

  it("New post keeps the draft being left and starts a blank one", async () => {
    const { server, saved } = fakeServer();
    const { result } = renderHook(() => useSyncedPostDraft({ account: "alice", initial: BLANK, server }));
    act(() => result.current.update({ title: "First" }));
    const first = result.current.id;
    act(() => result.current.newPost());
    expect(result.current.id).not.toBe(first);
    expect(result.current.draft.title).toBe("");
    expect(currentDraftId("alice")).toBe(result.current.id);
    await waitFor(() => expect(saved).toMatchObject([{ id: first, title: "First" }]));
    expect(readDeviceCopy("alice", first)?.content.title).toBe("First");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/** The Save toggle's Server Action: input checked, origin and session first, the session's account, rate-limited. */

const m = vi.hoisted(() => ({ auth: null as unknown, allowed: true, set: vi.fn() }));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: async () => m.auth }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: async () => ({ allowed: m.allowed }) }));
vi.mock("./bookmark.data", () => ({ setBookmark: m.set, getSavedPage: vi.fn() }));

const { saveBookmark } = await import("./bookmark.actions");

beforeEach(() => {
  m.auth = { ok: true, session: testSession("me") };
  m.allowed = true;
  m.set.mockReset();
});

describe("saveBookmark", () => {
  it("saves for the session's account", async () => {
    expect(await saveBookmark({ author: "alice", permlink: "p", saved: true })).toEqual({ success: true, data: undefined });
    expect(m.set).toHaveBeenCalledWith("me", { author: "alice", permlink: "p", saved: true }, true);
  });

  it("refuses bad input, other origins or no session, and too many saves", async () => {
    expect(await saveBookmark({ author: "Bad Name", permlink: "p", saved: true })).toEqual({ success: false, error: "invalid-input" });
    m.auth = { ok: false, error: "forbidden-origin" };
    expect(await saveBookmark({ author: "alice", permlink: "p", saved: false })).toEqual({ success: false, error: "forbidden-origin" });
    m.auth = { ok: true, session: testSession("me") };
    m.allowed = false;
    expect(await saveBookmark({ author: "alice", permlink: "p", saved: false })).toEqual({ success: false, error: "rate-limited" });
    expect(m.set).not.toHaveBeenCalled();
  });
});

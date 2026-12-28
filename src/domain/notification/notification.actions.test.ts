import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

import { NOTIFICATION_DEFAULTS } from "./notification";

/** The read marker and settings actions: session's account, and the "mark read when I open them" choice. */

const m = vi.hoisted(() => ({ auth: null as unknown, autoRead: true, markRead: vi.fn(), store: vi.fn() }));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: async () => m.auth }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: async () => ({ allowed: true }) }));
vi.mock("./notification.data", () => ({
  getNotificationState: async () => ({ lastReadAt: null, settings: { ...NOTIFICATION_DEFAULTS, autoRead: m.autoRead } }),
  markRead: m.markRead,
  saveNotificationSettings: m.store,
  readNotificationPage: vi.fn(),
}));

const { markNotificationsRead, saveNotificationSettings } = await import("./notification.actions");

beforeEach(() => {
  m.auth = { ok: true, session: testSession("me") };
  m.autoRead = true;
  m.markRead.mockReset();
  m.store.mockReset();
});

describe("markNotificationsRead", () => {
  it("moves the marker on opening when the choice is on, and always for Mark all as read", async () => {
    expect(await markNotificationsRead("2026-12-20T11:00:00.000Z")).toEqual({ success: true, data: undefined });
    expect(m.markRead).toHaveBeenLastCalledWith("me", "2026-12-20T11:00:00.000Z");
    m.autoRead = false;
    await markNotificationsRead();
    expect(m.markRead).toHaveBeenLastCalledWith("me", null);
  });

  it("leaves the marker when opening and the choice is off (a page loaded before the change)", async () => {
    m.autoRead = false;
    expect(await markNotificationsRead("2026-12-20T11:00:00.000Z")).toEqual({ success: true, data: undefined });
    expect(m.markRead).not.toHaveBeenCalled();
  });
});

describe("saveNotificationSettings", () => {
  it("stores the choice with the kinds, defaulting it for an older page", async () => {
    await saveNotificationSettings({ ...NOTIFICATION_DEFAULTS, autoRead: false });
    expect(m.store).toHaveBeenLastCalledWith("me", { ...NOTIFICATION_DEFAULTS, autoRead: false });
    const kinds = Object.fromEntries(Object.entries(NOTIFICATION_DEFAULTS).filter(([key]) => key !== "autoRead"));
    await saveNotificationSettings(kinds as unknown as typeof NOTIFICATION_DEFAULTS);
    expect(m.store).toHaveBeenLastCalledWith("me", NOTIFICATION_DEFAULTS);
    expect(await saveNotificationSettings({ ...NOTIFICATION_DEFAULTS, autoRead: "off" as unknown as boolean })).toEqual({ success: false, error: "invalid-input" });
  });
});

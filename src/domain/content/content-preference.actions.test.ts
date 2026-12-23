import { beforeEach, describe, expect, it, vi } from "vitest";

import { testSession } from "@/test/app-providers";

/** Settings → Content's Server Action: input checked, origin and session first, the session's account, rate-limited. */

const m = vi.hoisted(() => ({ auth: null as unknown, allowed: true, save: vi.fn() }));

vi.mock("@/domain/session/session.data", () => ({ authorizeAction: async () => m.auth }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: async () => ({ allowed: m.allowed }) }));
vi.mock("./content-preference.data", () => ({ saveContentPreferences: m.save }));

const { saveContentPreferences } = await import("./content-preference.actions");

beforeEach(() => {
  m.auth = { ok: true, session: testSession("me") };
  m.allowed = true;
  m.save.mockReset();
});

describe("saveContentPreferences", () => {
  it("saves for the session's account, never one named in the input", async () => {
    expect(await saveContentPreferences({ hideAutomated: false, account: "someone-else" })).toEqual({ success: true, data: undefined });
    expect(m.save).toHaveBeenCalledWith("me", { hideAutomated: false });
  });

  it("saves only the choices given (a language alone)", async () => {
    expect(await saveContentPreferences({ locale: "pt-BR" })).toEqual({ success: true, data: undefined });
    expect(m.save).toHaveBeenCalledWith("me", { locale: "pt-BR" });
  });

  it("refuses bad input, other origins, no session and too many changes", async () => {
    expect(await saveContentPreferences({ hideAutomated: "off" })).toEqual({ success: false, error: "invalid-input" });
    m.auth = { ok: false, error: "forbidden-origin" };
    expect(await saveContentPreferences({ hideAutomated: false })).toEqual({ success: false, error: "forbidden-origin" });
    m.auth = { ok: false, error: "not-logged-in" };
    expect(await saveContentPreferences({ hideAutomated: false })).toEqual({ success: false, error: "not-logged-in" });
    m.auth = { ok: true, session: testSession("me") };
    m.allowed = false;
    expect(await saveContentPreferences({ hideAutomated: false })).toEqual({ success: false, error: "rate-limited" });
    expect(m.save).not.toHaveBeenCalled();
  });

  it("answers failed when the database write fails", async () => {
    m.save.mockRejectedValueOnce(new Error("db down"));
    expect(await saveContentPreferences({ hideAutomated: true })).toEqual({ success: false, error: "failed" });
  });
});

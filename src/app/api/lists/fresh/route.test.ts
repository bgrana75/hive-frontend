import { beforeEach, describe, expect, it, vi } from "vitest";

/** POST /api/lists/fresh: input checked, statuses mapped, never cached on the way. */

const m = vi.hoisted(() => ({ result: null as unknown, calls: [] as unknown[] }));
vi.mock("@/domain/feed/fresh.data", () => ({
  readFreshList: async (...args: unknown[]) => {
    m.calls.push(args);
    return m.result;
  },
}));

const { POST } = await import("./route");

const request = (body: unknown) => new Request("http://localhost/api/lists/fresh", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  m.calls = [];
  m.result = { status: "ok", items: [{ key: "1", at: "t" }] };
});

describe("POST /api/lists/fresh", () => {
  it("answers the items (and the page when asked); per-user answers are private", async () => {
    const response = await POST(request({ list: { kind: "following" }, page: false }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [{ key: "1", at: "t" }] });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(m.calls).toEqual([[{ kind: "following" }, false]]);
  });

  it("refuses bad input before reading", async () => {
    const response = await POST(request({ list: { kind: "posts", sort: "top", scope: { kind: "all" } }, page: false }));
    expect(response.status).toBe(400);
    expect(m.calls).toEqual([]);
  });

  it("maps refusals to statuses", async () => {
    for (const [status, code] of [["forbidden-origin", 403], ["not-logged-in", 401], ["rate-limited", 429], ["unavailable", 503]] as const) {
      m.result = { status };
      const response = await POST(request({ list: { kind: "for-you" }, page: true }));
      expect(response.status).toBe(code);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });
});

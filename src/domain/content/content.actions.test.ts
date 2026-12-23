import { beforeEach, describe, expect, it, vi } from "vitest";

/** The composer's preview action: checks first, rendered by the one renderer, and never a thrown error. */

const m = vi.hoisted(() => ({ sameOrigin: true, limit: vi.fn(async () => ({ allowed: true })) }));

vi.mock("@/server/request", () => ({ isSameOrigin: async () => m.sameOrigin }));
vi.mock("@/domain/rate-limit/requester.data", () => ({ hitRequesterRateLimit: m.limit }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: vi.fn() }));
vi.mock("@/domain/session/session.data", () => ({ authorizeAction: vi.fn() }));
vi.mock("./content-deletion.data", () => ({ getContentDeletion: vi.fn() }));
vi.mock("./content-render", () => ({ getContentRenderer: async () => (body: string) => `<p>${body}</p>` }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ info: vi.fn(), error: vi.fn() }) }));

const { previewBody } = await import("./content.actions");

beforeEach(() => {
  m.sameOrigin = true;
  m.limit.mockReset();
  m.limit.mockResolvedValue({ allowed: true });
});

describe("previewBody", () => {
  it("renders the body through the one renderer", async () => {
    expect(await previewBody("hi", "post")).toEqual({ success: true, data: { html: "<p>hi</p>" } });
    expect(m.limit).toHaveBeenCalledWith("contentPreview");
  });

  it("refuses other origins and too many previews", async () => {
    m.sameOrigin = false;
    expect(await previewBody("hi")).toEqual({ success: false, error: "forbidden-origin" });
    m.sameOrigin = true;
    m.limit.mockResolvedValueOnce({ allowed: false });
    expect(await previewBody("hi")).toEqual({ success: false, error: "rate-limited" });
  });

  it("answers unavailable, never throws, when the limit cannot be checked", async () => {
    m.limit.mockRejectedValueOnce(new Error("Can't reach database server"));
    expect(await previewBody("hi")).toEqual({ success: false, error: "unavailable" });
  });
});

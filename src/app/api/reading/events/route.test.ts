import { describe, expect, it, vi } from "vitest";

/** The reading-events endpoint: invalid bodies refused, a database failure answers 503 instead of throwing. */

const m = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock("@/domain/reading/reading-report.data", () => ({ recordReadingReport: m.record }));

const { POST } = await import("./route");

const post = (body: string) => POST(new Request("http://localhost/api/reading/events", { method: "POST", body }));

describe("POST /api/reading/events", () => {
  it("refuses a body that is not a valid report, without reading the database", async () => {
    const response = await post("not json");
    expect(response.status).toBe(400);
    expect(m.record).not.toHaveBeenCalled();
  });

  it("answers the stored status, never cached", async () => {
    m.record.mockResolvedValueOnce({ status: "stored", count: 1 });
    const response = await post(JSON.stringify({ events: [{ kind: "open", author: "alice", permlink: "p" }] }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "stored" });
  });

  it("answers 503 'unavailable' when storing fails (e.g. the table is not migrated yet)", async () => {
    m.record.mockRejectedValueOnce(new Error('relation "reading_event" does not exist'));
    const response = await post(JSON.stringify({ events: [{ kind: "open", author: "alice", permlink: "p" }] }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
  });
});

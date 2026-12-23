import { beforeEach, describe, expect, it, vi } from "vitest";

/** The retention stream: old content, signing and image upload audit rows and reading events past 90 days, reblogs past 180 days, and expired pending actions, in one pass; one part failing does not stop the others. */

const m = vi.hoisted(() => ({ deleted: [] as { table: string; where: unknown }[], finished: vi.fn(), readingMissing: false }));
const table = (name: string, count: number) => ({
  deleteMany: async ({ where }: { where: unknown }) => {
    m.deleted.push({ table: name, where });
    return { count };
  },
});

vi.mock("next/cache", () => ({ revalidateTag: () => undefined }));
vi.mock("@/server/db", () => ({
  getDb: () => ({
    content: table("content", 3),
    signingAudit: table("signingAudit", 2),
    imageUploadAudit: table("imageUploadAudit", 4),
    pendingAction: table("pendingAction", 5),
    reblog: table("reblog", 7),
    readingEvent: m.readingMissing ? { deleteMany: async () => { throw new Error("relation \"reading_event\" does not exist"); } } : table("readingEvent", 6),
  }),
}));
vi.mock("@/domain/interest-profile/interest-profile.data", () => ({ deleteInterestProfile: vi.fn(), markProfileDirty: vi.fn() }));
vi.mock("./ingest.data", () => ({ finishRun: m.finished }));

const { pruneRetention } = await import("./retention.data");
const { SIGNING_AUDIT_RETENTION_DAYS } = await import("@/domain/signing/signing-audit.data");

beforeEach(() => {
  m.deleted = [];
  m.finished.mockReset();
  m.readingMissing = false;
});

describe("pruneRetention", () => {
  it("deletes audit rows and reading events older than 90 days, expired pending actions and old content, and records one run", async () => {
    const now = new Date("2026-12-22T00:00:00Z");
    const result = await pruneRetention(now);
    expect(SIGNING_AUDIT_RETENTION_DAYS).toBe(90);
    expect(m.deleted).toContainEqual({ table: "signingAudit", where: { createdAt: { lt: new Date("2026-09-23T00:00:00Z") } } });
    expect(m.deleted).toContainEqual({ table: "imageUploadAudit", where: { createdAt: { lt: new Date("2026-09-23T00:00:00Z") } } });
    expect(m.deleted).toContainEqual({ table: "pendingAction", where: { expiresAt: { lt: now } } });
    expect(m.deleted).toContainEqual({ table: "readingEvent", where: { createdAt: { lt: new Date("2026-09-23T00:00:00Z") } } });
    expect(m.deleted).toContainEqual({ table: "reblog", where: { rebloggedAt: { lt: new Date("2026-06-25T00:00:00Z") } } });
    expect(m.deleted.map(({ table: name }) => name).sort()).toEqual(["content", "imageUploadAudit", "pendingAction", "readingEvent", "reblog", "signingAudit"]);
    expect(result).toMatchObject({ stream: "retention", written: 27 });
    expect(m.finished).toHaveBeenCalledWith("retention", expect.objectContaining({ completed: true, count: 27 }));
  });

  it("still prunes and records the other parts when one fails (e.g. a table not migrated yet), then reports that part as the stream's error", async () => {
    m.readingMissing = true;
    await expect(pruneRetention(new Date("2026-12-22T00:00:00Z"))).rejects.toThrow(/reading events: relation "reading_event" does not exist/);
    expect(m.deleted.map(({ table: name }) => name).sort()).toEqual(["content", "imageUploadAudit", "pendingAction", "reblog", "signingAudit"]);
    expect(m.finished).toHaveBeenCalledWith("retention", expect.objectContaining({ completed: true, count: 21 }));
  });
});

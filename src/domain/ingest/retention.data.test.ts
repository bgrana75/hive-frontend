import { beforeEach, describe, expect, it, vi } from "vitest";

/** The retention stream: old content, signing audit rows past 90 days, expired pending actions and reading events past 90 days, in one pass. */

const m = vi.hoisted(() => ({ deleted: [] as { table: string; where: unknown }[], finished: vi.fn() }));
const table = (name: string, count: number) => ({
  deleteMany: async ({ where }: { where: unknown }) => {
    m.deleted.push({ table: name, where });
    return { count };
  },
});

vi.mock("next/cache", () => ({ revalidateTag: () => undefined }));
vi.mock("@/server/db", () => ({ getDb: () => ({ content: table("content", 3), signingAudit: table("signingAudit", 2), pendingAction: table("pendingAction", 5), readingEvent: table("readingEvent", 4) }) }));
vi.mock("@/domain/interest-profile/interest-profile.data", () => ({ deleteInterestProfile: vi.fn(), markProfileDirty: vi.fn() }));
vi.mock("@/domain/session/session.data", () => ({ getSession: vi.fn() }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: vi.fn() }));
vi.mock("./ingest.data", () => ({ finishRun: m.finished }));

const { pruneRetention } = await import("./retention.data");
const { SIGNING_AUDIT_RETENTION_DAYS } = await import("@/domain/signing/signing-audit.data");

beforeEach(() => {
  m.deleted = [];
  m.finished.mockReset();
});

describe("pruneRetention", () => {
  it("deletes audit rows and reading events older than 90 days, expired pending actions and old content, and records one run", async () => {
    const now = new Date("2026-12-22T00:00:00Z");
    const result = await pruneRetention(now);
    expect(SIGNING_AUDIT_RETENTION_DAYS).toBe(90);
    expect(m.deleted).toContainEqual({ table: "signingAudit", where: { createdAt: { lt: new Date("2026-09-23T00:00:00Z") } } });
    expect(m.deleted).toContainEqual({ table: "pendingAction", where: { expiresAt: { lt: now } } });
    expect(m.deleted).toContainEqual({ table: "readingEvent", where: { createdAt: { lt: new Date("2026-09-23T00:00:00Z") } } });
    expect(m.deleted.map(({ table: name }) => name).sort()).toEqual(["content", "pendingAction", "readingEvent", "signingAudit"]);
    expect(result).toMatchObject({ stream: "retention", written: 14 });
    expect(m.finished).toHaveBeenCalledWith("retention", expect.objectContaining({ completed: true, count: 14 }));
  });
});

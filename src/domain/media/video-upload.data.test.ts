import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = {
  id: bigint;
  account: string;
  asset: string;
  host: string;
  embedUrl: string;
  short: boolean;
  state: string;
  hivePermlink: string | null;
  failureReason: string | null;
  attempts: number;
  nextAttemptAt: Date | null;
  createdAt: Date;
  uploadedAt?: Date | null;
  publishedAt?: Date | null;
  linkedAt?: Date | null;
};

/** A tiny in-memory `video_upload` table: equality, `in`, `lt`, `lte` and `OR`, as the DAL uses them. */
const m = vi.hoisted(() => {
  const rows: Row[] = [];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, condition]) => {
      if (key === "OR") return (condition as Record<string, unknown>[]).some((part) => matches(row, part));
      const value = row[key];
      if (condition !== null && typeof condition === "object" && !(condition instanceof Date)) {
        const c = condition as { in?: unknown[]; lt?: Date; lte?: Date };
        if (c.in) return c.in.includes(value);
        if (c.lt) return value instanceof Date && value < c.lt;
        if (c.lte) return value instanceof Date && value <= c.lte;
      }
      return value === condition;
    });
  const table = {
    create: vi.fn(async ({ data }: { data: Partial<Row> }) => {
      const row = { id: BigInt(rows.length + 1), hivePermlink: null, failureReason: null, attempts: 0, nextAttemptAt: null, createdAt: new Date(), ...data } as Row;
      rows.push(row);
      return row;
    }),
    findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => rows.find((row) => matches(row, where)) ?? null),
    findMany: vi.fn(async ({ where, take }: { where: Record<string, unknown>; take: number }) => rows.filter((row) => matches(row, where)).slice(0, take)),
    updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
      const hit = rows.filter((row) => matches(row, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    }),
  };
  return {
    rows,
    table,
    env: { VIDEO_UPLOAD_ENABLED: true },
    configured: { value: true },
    allowed: { value: true },
    pickUploadHost: vi.fn(async (): Promise<string | null> => "https://embed.example"),
    mintUploadToken: vi.fn(async (host: string, request: { owner: string }) => {
      void host;
      return { token: "tok", asset: "abc123", embedUrl: `https://play.3speak.tv/embed?v=${request.owner}/abc123` };
    }),
    readVideo: vi.fn(async (): Promise<{ owner: string } | null> => ({ owner: "alice" })),
    linkVideoToHive: vi.fn(async (...args: unknown[]) => void args),
    setVideoThumbnail: vi.fn(async (...args: unknown[]) => void args),
    readBridgePost: vi.fn(async (): Promise<{ title: string; body: string; json_metadata: unknown } | null> => null),
  };
});

vi.mock("@/config/env", () => ({ env: m.env }));
vi.mock("@/server/db", () => ({ getDb: () => ({ videoUpload: m.table }), isDbConfigured: () => true }));
vi.mock("@/server/logger", () => ({ createLogger: () => ({ error: () => undefined, info: () => undefined }) }));
vi.mock("@/domain/rate-limit/rate-limit.data", () => ({ hitRateLimit: vi.fn(async () => ({ allowed: m.allowed.value })) }));
vi.mock("@/domain/content/bridge.data", () => ({ readBridgePost: m.readBridgePost }));
vi.mock("@/server/threespeak", () => {
  class ThreeSpeakUploadError extends Error {
    constructor(readonly kind: string) {
      super(kind);
    }
  }
  return {
    ThreeSpeakUploadError,
    isThreeSpeakConfigured: () => m.configured.value,
    pickUploadHost: m.pickUploadHost,
    mintUploadToken: m.mintUploadToken,
    readVideo: m.readVideo,
    linkVideoToHive: m.linkVideoToHive,
    setVideoThumbnail: m.setVideoThumbnail,
  };
});

import { ThreeSpeakUploadError } from "@/server/threespeak";

import { threeSpeakVideoBlock } from "./video-upload";
import { abandonVideoUpload, confirmVideoUploaded, isPublishableVideo, issueVideoUpload, linkPublishedVideos, recordVideoPublished } from "./video-upload.data";

/** Video uploads on the server: the record, its states and the bridge; the DB, 3Speak and Hive are mocked. */

const ORIGIN = "https://hivebr.app";

beforeEach(() => {
  m.rows.length = 0;
  m.env.VIDEO_UPLOAD_ENABLED = true;
  m.configured.value = true;
  m.allowed.value = true;
  for (const mock of [m.pickUploadHost, m.mintUploadToken, m.readVideo, m.linkVideoToHive, m.setVideoThumbnail, m.readBridgePost]) mock.mockClear();
});

describe("issueVideoUpload", () => {
  it("mints a token for the session's account with our app name, origin and the mode's limits, and records it", async () => {
    const issued = await issueVideoUpload("alice", "short", ORIGIN);
    expect(issued).toEqual({ ok: true, value: { token: "tok", host: "https://embed.example", asset: "abc123", embedUrl: "https://play.3speak.tv/embed?v=alice/abc123", mode: "short", maxBytes: 500 * 1024 * 1024 } });
    expect(m.mintUploadToken).toHaveBeenCalledWith("https://embed.example", { owner: "alice", frontendApp: "hivebr", short: true, allowedOrigin: ORIGIN, maxFileSize: 500 * 1024 * 1024, ttlSeconds: 1800 });
    expect(m.rows).toMatchObject([{ account: "alice", asset: "abc123", short: true, state: "token-issued" }]);
  });

  it("refuses when the switch is off or the key missing, over the limits, and when no host answers", async () => {
    m.env.VIDEO_UPLOAD_ENABLED = false;
    expect(await issueVideoUpload("alice", "long", ORIGIN)).toEqual({ ok: false, error: "upload-off" });
    m.env.VIDEO_UPLOAD_ENABLED = true;
    m.configured.value = false;
    expect(await issueVideoUpload("alice", "long", ORIGIN)).toEqual({ ok: false, error: "upload-off" });
    m.configured.value = true;
    m.allowed.value = false;
    expect(await issueVideoUpload("alice", "long", ORIGIN)).toEqual({ ok: false, error: "rate-limited" });
    m.allowed.value = true;
    m.pickUploadHost.mockResolvedValueOnce(null);
    expect(await issueVideoUpload("alice", "long", ORIGIN)).toEqual({ ok: false, error: "unavailable" });
    m.mintUploadToken.mockRejectedValueOnce(new ThreeSpeakUploadError("refused"));
    expect(await issueVideoUpload("alice", "long", ORIGIN)).toEqual({ ok: false, error: "unavailable" });
    expect(m.rows).toHaveLength(0);
  });
});

describe("the record's states", () => {
  it("token-issued → uploaded (checked at 3Speak) → publishable once → published-on-hive", async () => {
    await issueVideoUpload("alice", "long", ORIGIN);
    expect(await isPublishableVideo("alice", "abc123", "long")).toBe(false); // not uploaded yet
    expect(await confirmVideoUploaded("alice", "abc123")).toEqual({ ok: true, value: null });
    expect(m.rows[0].state).toBe("uploaded");
    expect(await isPublishableVideo("alice", "abc123", "long")).toBe(true);
    expect(await isPublishableVideo("alice", "abc123", "short")).toBe(false); // issued for a long video
    expect(await isPublishableVideo("bob", "abc123", "long")).toBe(false); // another account
    m.env.VIDEO_UPLOAD_ENABLED = false;
    expect(await isPublishableVideo("alice", "abc123", "long")).toBe(false); // the switch
    m.env.VIDEO_UPLOAD_ENABLED = true;
    await recordVideoPublished("alice", "abc123", "my-post", "long");
    expect(m.rows[0]).toMatchObject({ state: "published-on-hive", hivePermlink: "my-post", attempts: 0 });
    expect(await isPublishableVideo("alice", "abc123", "long")).toBe(false); // one asset, one post
  });

  it("refuses a confirmation for an asset 3Speak does not know or that is another owner's; trusts our record when 3Speak is down", async () => {
    await issueVideoUpload("alice", "short", ORIGIN);
    m.readVideo.mockResolvedValueOnce(null);
    expect(await confirmVideoUploaded("alice", "abc123")).toEqual({ ok: false, error: "failed" });
    m.readVideo.mockResolvedValueOnce({ owner: "mallory" });
    expect(await confirmVideoUploaded("alice", "abc123")).toEqual({ ok: false, error: "failed" });
    expect(await confirmVideoUploaded("bob", "abc123")).toEqual({ ok: false, error: "failed" });
    m.readVideo.mockRejectedValueOnce(new ThreeSpeakUploadError("unavailable"));
    expect(await confirmVideoUploaded("alice", "abc123")).toEqual({ ok: true, value: null });
    expect(m.rows[0].state).toBe("uploaded");
  });

  it("a cancelled upload is failed and can no longer be published", async () => {
    await issueVideoUpload("alice", "short", ORIGIN);
    await confirmVideoUploaded("alice", "abc123");
    await abandonVideoUpload("alice", "abc123");
    expect(m.rows[0]).toMatchObject({ state: "failed", failureReason: "cancelled" });
    expect(await isPublishableVideo("alice", "abc123", "short")).toBe(false);
  });
});

describe("linkPublishedVideos (the bridge)", () => {
  const NOW = new Date("2026-12-24T12:00:00Z");
  const published = async () => {
    await issueVideoUpload("alice", "long", ORIGIN);
    await confirmVideoUploaded("alice", "abc123");
    await recordVideoPublished("alice", "abc123", "my-post", "long");
    m.rows[0].nextAttemptAt = new Date(NOW.getTime() - 1);
  };
  const metadata = { tags: ["travel"], video: threeSpeakVideoBlock("alice", { asset: "abc123", thumbnail: "https://images.hive.blog/t.jpg", duration: null }, "T") };

  it("binds the asset once the post is on chain and carries it, then sets the thumbnail", async () => {
    await published();
    m.readBridgePost.mockResolvedValueOnce({ title: "T", body: "B", json_metadata: metadata });
    const result = await linkPublishedVideos(NOW);
    expect(m.linkVideoToHive).toHaveBeenCalledWith("https://embed.example", "abc123", { hiveAuthor: "alice", hivePermlink: "my-post", hiveTitle: "T", hiveBody: "B", hiveTags: ["travel"] });
    expect(m.setVideoThumbnail).toHaveBeenCalledWith("https://embed.example", "abc123", "https://images.hive.blog/t.jpg");
    expect(m.rows[0]).toMatchObject({ state: "linked", attempts: 1, nextAttemptAt: null });
    expect(result.details).toMatchObject({ linked: 1 });
  });

  it("retries with a growing delay while the post is not on chain or 3Speak fails, and gives up after the last attempt", async () => {
    await published();
    await linkPublishedVideos(NOW);
    expect(m.rows[0]).toMatchObject({ state: "published-on-hive", attempts: 1, nextAttemptAt: new Date(NOW.getTime() + 60_000) });
    m.rows[0].nextAttemptAt = NOW;
    m.readBridgePost.mockResolvedValueOnce({ title: "T", body: "B", json_metadata: metadata });
    m.linkVideoToHive.mockRejectedValueOnce(new ThreeSpeakUploadError("unavailable"));
    await linkPublishedVideos(NOW);
    expect(m.rows[0]).toMatchObject({ state: "published-on-hive", attempts: 2 });
    m.rows[0].nextAttemptAt = NOW;
    m.rows[0].attempts = 23;
    await linkPublishedVideos(NOW);
    expect(m.rows[0]).toMatchObject({ state: "failed", failureReason: "bridge-gave-up" });
  });

  it("fails a row whose post carries another asset, without calling 3Speak", async () => {
    await published();
    m.readBridgePost.mockResolvedValueOnce({ title: "T", body: "B", json_metadata: { video: threeSpeakVideoBlock("alice", { asset: "other1", thumbnail: null, duration: null }, "T") } });
    await linkPublishedVideos(NOW);
    expect(m.linkVideoToHive).not.toHaveBeenCalled();
    expect(m.rows[0]).toMatchObject({ state: "failed", failureReason: "post-mismatch" });
  });

  it("abandons stale tokens and unpublished uploads, and skips without the key", async () => {
    await issueVideoUpload("alice", "long", ORIGIN);
    m.rows[0].createdAt = new Date(NOW.getTime() - 25 * 3_600_000);
    await linkPublishedVideos(NOW);
    expect(m.rows[0]).toMatchObject({ state: "failed", failureReason: "abandoned" });
    m.configured.value = false;
    expect((await linkPublishedVideos(NOW)).skipped).toBeDefined();
  });
});

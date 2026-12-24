import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const key = vi.hoisted(() => ({ value: "sk_test_never_real" as string | null }));
vi.mock("@/config/threespeak-key", () => ({ readThreeSpeakApiKey: () => key.value }));

import { isThreeSpeakConfigured, linkVideoToHive, mintUploadToken, pickUploadHost, readVideo, setVideoThumbnail, ThreeSpeakUploadError } from "./upload";

/** The 3Speak gateway against a mocked fetch: nothing leaves the machine. */

const HOST = "https://embed.example";
const fetchMock = vi.fn<typeof fetch>();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const REQUEST = { owner: "alice", frontendApp: "hivebr", short: true, allowedOrigin: "https://hivebr.app", maxFileSize: 1000, ttlSeconds: 1800 };

beforeEach(() => {
  key.value = "sk_test_never_real";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("mintUploadToken", () => {
  it("asks for a token for the named owner with our key, and returns the asset bound to it", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { token: "tok", permlink: "abc123", embed_url: "https://play.3speak.tv/embed?v=alice/abc123", expires_at: "x" }));
    await expect(mintUploadToken(HOST, REQUEST)).resolves.toEqual({ token: "tok", asset: "abc123", embedUrl: "https://play.3speak.tv/embed?v=alice/abc123" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${HOST}/uploads/token`);
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["X-API-Key"]).toBe("sk_test_never_real");
    expect(JSON.parse(init?.body as string)).toEqual({ owner: "alice", frontend_app: "hivebr", short: true, allowed_origins: ["https://hivebr.app"], max_file_size: 1000, ttl: 1800 });
  });

  it("distrusts an answer for another owner or a malformed asset", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { token: "tok", permlink: "abc123", embed_url: "https://play.3speak.tv/embed?v=mallory/abc123" }));
    await expect(mintUploadToken(HOST, REQUEST)).rejects.toMatchObject({ kind: "unavailable" });
    fetchMock.mockResolvedValueOnce(json(200, { token: "tok", permlink: "../x", embed_url: "https://play.3speak.tv/embed?v=alice/../x" }));
    await expect(mintUploadToken(HOST, REQUEST)).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("maps statuses to kinds, refuses without a key, and never puts the key in an error", async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: "bad key" }));
    const refused = await mintUploadToken(HOST, REQUEST).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ThreeSpeakUploadError);
    expect(refused).toMatchObject({ kind: "refused", status: 401 });
    expect(String((refused as Error).message)).not.toContain("sk_");
    fetchMock.mockResolvedValueOnce(json(503, {}));
    await expect(mintUploadToken(HOST, REQUEST)).rejects.toMatchObject({ kind: "unavailable" });
    fetchMock.mockRejectedValueOnce(new TypeError("network"));
    await expect(mintUploadToken(HOST, REQUEST)).rejects.toMatchObject({ kind: "unavailable" });
    key.value = null;
    expect(isThreeSpeakConfigured()).toBe(false);
    await expect(mintUploadToken(HOST, REQUEST)).rejects.toMatchObject({ kind: "not-configured" });
  });
});

describe("pickUploadHost", () => {
  it("takes the first healthy host with uploads on and disk to spare", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { status: "ok", acceptingUploads: false, freeDiskPct: 50 }))
      .mockResolvedValueOnce(json(200, { status: "ok", acceptingUploads: true, freeDiskPct: 2 }))
      .mockRejectedValueOnce(new TypeError("down"))
      .mockResolvedValueOnce(json(200, { status: "ok", acceptingUploads: true, freeDiskPct: 30 }));
    await expect(pickUploadHost(["https://a.example", "https://b.example", "https://c.example", "https://d.example"])).resolves.toBe("https://d.example");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(["https://a.example/health", "https://b.example/health", "https://c.example/health", "https://d.example/health"]);
  });

  it("is null when no host qualifies", async () => {
    fetchMock.mockResolvedValue(json(500, {}));
    await expect(pickUploadHost(["https://a.example"])).resolves.toBeNull();
  });
});

describe("the bridge, the thumbnail and the status", () => {
  it("posts the Hive post's facts to /video/{asset}/hive and the thumbnail to /thumbnail", async () => {
    fetchMock.mockResolvedValue(json(200, { success: true }));
    await linkVideoToHive(HOST, "abc123", { hiveAuthor: "alice", hivePermlink: "p", hiveTitle: "T", hiveBody: "B", hiveTags: ["x"] });
    await setVideoThumbnail(HOST, "abc123", "https://images.hive.blog/t.jpg");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([`${HOST}/video/abc123/hive`, `${HOST}/video/abc123/thumbnail`]);
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ hive_author: "alice", hive_permlink: "p", hive_title: "T", hive_body: "B", hive_tags: ["x"] });
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toEqual({ thumbnail_url: "https://images.hive.blog/t.jpg" });
  });

  it("refuses to build a URL from a malformed asset, without calling out", async () => {
    await expect(linkVideoToHive(HOST, "../admin", { hiveAuthor: "a", hivePermlink: "p", hiveTitle: "", hiveBody: "", hiveTags: [] })).rejects.toMatchObject({ kind: "refused" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads an asset's document, null when 3Speak does not know it", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { owner: "alice", permlink: "abc123", status: "published", hive_permlink: "p" }));
    await expect(readVideo(HOST, "abc123")).resolves.toMatchObject({ owner: "alice", status: "published" });
    fetchMock.mockResolvedValueOnce(json(404, { error: "Video not found" }));
    await expect(readVideo(HOST, "abc123")).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(json(200, { nope: true }));
    await expect(readVideo(HOST, "abc123")).rejects.toMatchObject({ kind: "unavailable" });
  });
});

import { describe, expect, it } from "vitest";

import { commentOperation } from "@/domain/comment/comment-operation";

import {
  bridgeRetryDelayMs,
  bridgeTagsOf,
  checkVideoFacts,
  chunkSizeFor,
  durationOf,
  MAX_BRIDGE_ATTEMPTS,
  ownVideoOf,
  precheckVideoFile,
  sniffVideoContainer,
  threeSpeakCommentOptions,
  threeSpeakVideoBlock,
  videoBody,
  videoDescription,
  videoInputSchema,
  withVideoOptions,
} from "./video-upload";

const URL_OF = (asset: string) => `https://play.3speak.tv/embed?v=alice/${asset}`;
const bytes = (...values: (number | string)[]) =>
  new Uint8Array(values.flatMap((value) => (typeof value === "string" ? [...value].map((character) => character.charCodeAt(0)) : [value])));

describe("the video block and the body", () => {
  const video = { asset: "abc123", thumbnail: "https://images.hive.blog/p/t.jpg", duration: 61 };

  it("writes the guide's block for the owner's asset, with the thumbnail in its source map", () => {
    expect(threeSpeakVideoBlock("alice", video, "Title")).toEqual({
      platform: "3speak",
      url: URL_OF("abc123"),
      reusable: false,
      thumbnail: video.thumbnail,
      info: { platform: "3speak", author: "alice", permlink: "abc123", title: "Title", duration: 61, sourceMap: [{ url: video.thumbnail, type: "thumbnail" }] },
    });
    expect(threeSpeakVideoBlock("alice", { asset: "abc123", thumbnail: null, duration: null }, "")).toEqual({
      platform: "3speak",
      url: URL_OF("abc123"),
      reusable: false,
      info: { platform: "3speak", author: "alice", permlink: "abc123", title: "", sourceMap: [] },
    });
  });

  it("leads the body with the player line, once, and gives the writer back their text", () => {
    expect(videoBody("alice", "abc123", "  Hello  ")).toBe(`${URL_OF("abc123")}\n\nHello`);
    expect(videoBody("alice", "abc123", "")).toBe(URL_OF("abc123"));
    expect(videoBody("alice", "abc123", `${URL_OF("abc123")}\n\nHello`)).toBe(`${URL_OF("abc123")}\n\nHello`);
    expect(videoDescription("alice", "abc123", `${URL_OF("abc123")}\n\nHello`)).toBe("Hello");
    expect(videoDescription("alice", "abc123", "Plain")).toBe("Plain");
  });

  it("adds the reward split only to a new post with a video", () => {
    const comment = commentOperation("alice", { permlink: "p", parentAuthor: "", parentPermlink: "travel", title: "T", body: "b" }, "x");
    expect(withVideoOptions(comment, video, true)).toEqual([comment, threeSpeakCommentOptions("alice", "p")]);
    expect(withVideoOptions(comment, video, false)).toEqual([comment]);
    expect(withVideoOptions(comment, null, true)).toEqual([comment]);
  });

  it("reads back the author's own block for an edit, and nothing else", () => {
    const metadata = { video: threeSpeakVideoBlock("alice", video, "T") };
    expect(ownVideoOf(metadata, "alice")).toEqual(video);
    expect(ownVideoOf(metadata, "bob")).toBeNull();
    expect(ownVideoOf({ video: { ...metadata.video, url: "https://3speak.tv/watch?v=alice/abc123" } }, "alice")).toBeNull();
    expect(ownVideoOf({ video: { ...metadata.video, platform: "youtube" } }, "alice")).toBeNull();
    expect(ownVideoOf({}, "alice")).toBeNull();
  });

  it("validates the action input", () => {
    expect(videoInputSchema.safeParse(video).success).toBe(true);
    expect(videoInputSchema.safeParse({ ...video, asset: "UPPER" }).success).toBe(false);
    expect(videoInputSchema.safeParse({ ...video, thumbnail: "http://insecure.example/t.jpg" }).success).toBe(false);
    expect(videoInputSchema.safeParse({ ...video, duration: 1.5 }).success).toBe(false);
  });
});

describe("checks in the browser", () => {
  it("tells containers by their first bytes, not by MIME type", () => {
    expect(sniffVideoContainer(bytes(0, 0, 0, 0x18, "ftypmp42"))).toBe("mp4");
    expect(sniffVideoContainer(bytes(0, 0, 0, 0x14, "ftypqt  "))).toBe("mp4"); // MOV
    expect(sniffVideoContainer(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe("matroska"); // MKV and WebM
    expect(sniffVideoContainer(bytes("RIFF", 0, 0, 0, 0, "AVI "))).toBe("avi");
    const ts = new Uint8Array(192);
    ts[0] = 0x47;
    ts[188] = 0x47;
    expect(sniffVideoContainer(ts)).toBe("mpeg-ts");
    expect(sniffVideoContainer(bytes("GIF89a", ...new Array<number>(190).fill(0)))).toBeNull(); // "G" is not enough
    expect(sniffVideoContainer(bytes(0xff, 0xd8, 0xff, 0xe0))).toBeNull(); // a JPEG
    expect(sniffVideoContainer(bytes("RIFF", 0, 0, 0, 0, "WAVE"))).toBeNull();
  });

  it("refuses wrong types and files over the mode's cap", () => {
    const mp4 = bytes(0, 0, 0, 0x18, "ftypmp42");
    expect(precheckVideoFile(1000, mp4, "short")).toBeNull();
    expect(precheckVideoFile(0, mp4, "short")).toBe("wrong-type");
    expect(precheckVideoFile(1000, bytes("GIF89a"), "long")).toBe("wrong-type");
    expect(precheckVideoFile(501 * 1024 * 1024, mp4, "short")).toBe("too-large");
    expect(precheckVideoFile(501 * 1024 * 1024, mp4, "long")).toBeNull();
    expect(precheckVideoFile(1025 * 1024 * 1024, mp4, "long")).toBe("too-large");
  });

  it("keeps Shorts upright and within 120 s; lets files without metadata through", () => {
    expect(checkVideoFacts({ durationSeconds: 120.3, width: 1080, height: 1920 }, "short")).toBeNull();
    expect(checkVideoFacts({ durationSeconds: 121, width: 1080, height: 1920 }, "short")).toBe("too-long");
    expect(checkVideoFacts({ durationSeconds: 30, width: 1920, height: 1080 }, "short")).toBe("not-portrait");
    expect(checkVideoFacts({ durationSeconds: 30, width: 1080, height: 1080 }, "short")).toBeNull(); // square is fine
    expect(checkVideoFacts({ durationSeconds: 3600, width: 1920, height: 1080 }, "long")).toBeNull();
    expect(checkVideoFacts({ durationSeconds: Infinity, width: 0, height: 0 }, "short")).toBeNull();
    expect(checkVideoFacts(null, "short")).toBeNull();
    expect(durationOf({ durationSeconds: 61.6, width: 1, height: 1 })).toBe(62);
    expect(durationOf({ durationSeconds: NaN, width: 1, height: 1 })).toBeNull();
    expect(durationOf(null)).toBeNull();
  });

  it("picks the chunk size as 3Speak's client does", () => {
    const MB = 1024 * 1024;
    expect(chunkSizeFor(900 * MB, true)).toBe(512 * 1024);
    expect(chunkSizeFor(900 * MB, false)).toBe(4 * MB);
    expect(chunkSizeFor(100 * MB, false)).toBe(2 * MB);
    expect(chunkSizeFor(10 * MB, false)).toBe(1 * MB);
  });
});

describe("the bridge's retries", () => {
  it("waits 30 s, doubling up to 6 hours, and gives up after about four days", () => {
    expect(bridgeRetryDelayMs(0)).toBe(30_000);
    expect(bridgeRetryDelayMs(3)).toBe(240_000);
    expect(bridgeRetryDelayMs(20)).toBe(6 * 3_600_000);
    const total = Array.from({ length: MAX_BRIDGE_ATTEMPTS }, (_, attempt) => bridgeRetryDelayMs(attempt)).reduce((sum, ms) => sum + ms, 0);
    expect(total / 86_400_000).toBeGreaterThan(3);
    expect(total / 86_400_000).toBeLessThan(5);
  });

  it("passes the post's string tags, at most 10", () => {
    expect(bridgeTagsOf({ tags: ["a", 1, "", "b", ...Array.from({ length: 12 }, (_, i) => `t${i}`)] })).toHaveLength(10);
    expect(bridgeTagsOf({ tags: ["hive-1", "x"] })).toEqual(["hive-1", "x"]);
    expect(bridgeTagsOf(null)).toEqual([]);
  });
});

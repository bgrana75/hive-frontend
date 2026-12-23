import { describe, expect, it } from "vitest";

import { VIDEO_HOSTS } from "@/config/video";
import { embedName, embedOf, embedPlayerUrl } from "@/domain/content/embed";

import { videoSourceOf } from "./video";

const CID = "bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme";

describe("videoSourceOf", () => {
  it("takes any path on each allow-listed host when the author embedded it", () => {
    for (const { host, name } of VIDEO_HOSTS) {
      expect(videoSourceOf(`https://${host}/ipfs/${CID}`, { embedded: true })).toEqual({ url: `https://${host}/ipfs/${CID}`, name });
    }
  });

  it("takes a plain link only when it names a video file", () => {
    expect(videoSourceOf(`https://ipfs.skatehive.app/ipfs/${CID}`, { embedded: false })).toBeNull();
    for (const ext of ["mp4", "MP4", "m4v", "webm", "mov"]) {
      expect(videoSourceOf(`https://media.liketu.social/clips/a/play.${ext}`, { embedded: false })?.name).toBe("Liketu");
    }
    expect(videoSourceOf("https://media.liketu.social/clips/a/play.mp4?x=1", { embedded: false })?.url).toBe("https://media.liketu.social/clips/a/play.mp4?x=1");
    expect(videoSourceOf("https://media.liketu.social/clips/a/still.jpg", { embedded: false })).toBeNull();
  });

  it("refuses other hosts, lookalikes, http, credentials, ports, protocol tricks and empty paths", () => {
    const refused = [
      "https://gateway.pinata.cloud/ipfs/x.mp4",
      "https://example.com/movie.mp4",
      "https://ipfs.skatehive.app.evil.example/ipfs/x",
      "https://evil-ipfs.skatehive.app/ipfs/x",
      "http://ipfs.skatehive.app/ipfs/x",
      "https://user:pass@ipfs.skatehive.app/ipfs/x",
      "https://ipfs.skatehive.app:8443/ipfs/x",
      "javascript:alert(1)//ipfs.skatehive.app/x.mp4",
      "https://ipfs.skatehive.app/",
      "not a url",
      `https://ipfs.skatehive.app/${"a".repeat(1_100)}`,
    ];
    for (const href of refused) expect(videoSourceOf(href, { embedded: true }), href).toBeNull();
  });

  it("accepts a protocol-relative source as https", () => {
    expect(videoSourceOf(`//ipfs.skatehive.app/ipfs/${CID}`, { embedded: true })?.url).toBe(`https://ipfs.skatehive.app/ipfs/${CID}`);
  });
});

describe("embeds of video files", () => {
  it("embedOf, embedPlayerUrl and embedName agree, and the browser re-checks the id", () => {
    const url = `https://ipfs.skatehive.app/ipfs/${CID}`;
    const embed = embedOf(url, { embedded: true });
    expect(embed).toEqual({ provider: "video", id: url, url, thumbnail: null, name: "Skatehive" });
    expect(embedOf(url)).toBeNull();
    expect(embedPlayerUrl("video", url)).toBe(url);
    expect(embedName("video", url)).toBe("Skatehive");
    expect(embedPlayerUrl("video", "https://evil.example/x.mp4")).toBeNull();
    expect(embedPlayerUrl("video", "javascript:alert(1)")).toBeNull();
    expect(embedName("youtube", "x")).toBe("YouTube");
  });
});

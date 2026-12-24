import { describe, expect, it } from "vitest";

import { VIDEO_HOSTS } from "@/config/video";
import { embedName, embedOf, embedPlayerUrl, threeSpeakUrlPattern } from "@/domain/content/embed";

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

describe("3Speak player URLs", () => {
  it("plays new ids and old permlinks from play.3speak.tv, bare, starting after the press", () => {
    expect(embedPlayerUrl("3speak", "vitorinov1deos/oinu4gef")).toBe("https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef&mode=iframe&autoplay=1");
    expect(embedPlayerUrl("3speak", "ahmadmanga/getting-good-monsters-with-642")).toBe(
      "https://play.3speak.tv/embed?v=ahmadmanga/getting-good-monsters-with-642&mode=iframe&autoplay=1",
    );
    expect(embedPlayerUrl("3speak", "alice/bad id")).toBeNull();
    expect(embedPlayerUrl("3speak", "alice/a/b")).toBeNull();
  });

  it("starts a feed's player muted, looping and filling its box, playing at once only when asked (Shorts)", () => {
    expect(embedPlayerUrl("3speak", "dilshadi4/5u3xu7ku", { mode: "feed", autoplay: true })).toBe(
      "https://play.3speak.tv/embed?v=dilshadi4/5u3xu7ku&mode=iframe&mute=1&loop=1&layout=fill&autoplay=1",
    );
    expect(embedPlayerUrl("3speak", "dilshadi4/5u3xu7ku", { mode: "feed", autoplay: false })).toBe(
      "https://play.3speak.tv/embed?v=dilshadi4/5u3xu7ku&mode=iframe&mute=1&loop=1&layout=fill",
    );
  });

  it("matches 3Speak's hosts in SQL's pattern (the Videos view's 3Speak filter), and nothing else", () => {
    const pattern = new RegExp(threeSpeakUrlPattern());
    for (const url of ["https://play.3speak.tv/embed?v=a/b", "https://3speak.tv/watch?v=a/b", "https://www.3speak.tv/watch?v=a/b", "http://3speak.online/x", "https://3speak.co/x"]) {
      expect(pattern.test(url), url).toBe(true);
    }
    for (const url of ["https://www.youtube.com/embed/x", "https://evil3speak.tv/x", "https://3speak.tv.evil.example/x", ""]) {
      expect(pattern.test(url), url).toBe(false);
    }
  });

  it("recognises every link form found in posts", () => {
    for (const href of [
      "https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef",
      "https://play.3speak.tv/watch?v=mimster/vn2qfwvc",
      "https://3speak.tv/watch?v=ahmadmanga/getting-good-monsters-with-642",
      "https://3speak.tv/embed?v=alice/abcd1234",
    ]) {
      expect(embedOf(href)?.provider, href).toBe("3speak");
    }
  });
});

describe("YouTube player URLs", () => {
  it("play from youtube-nocookie.com with the JS API on (our pause command), keeping the start", () => {
    expect(embedPlayerUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&enablejsapi=1");
    expect(embedPlayerUrl("youtube", "dQw4w9WgXcQ?start=90")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&enablejsapi=1&start=90");
  });
});

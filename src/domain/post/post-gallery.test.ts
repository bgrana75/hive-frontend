import { describe, expect, it } from "vitest";

import { proxiedImageUrl } from "@/domain/media/media";

import { CARD_GALLERY_MAX, cardGalleryOf } from "./post-gallery";

const pictures = Array.from({ length: 14 }, (_, index) => `https://files.example/${index}.jpg`);

describe("cardGalleryOf", () => {
  it("proxies every picture, keeps their order (cover first) and caps the list", () => {
    const gallery = cardGalleryOf(pictures, null);
    expect(gallery).toHaveLength(CARD_GALLERY_MAX);
    expect(gallery).toEqual(pictures.slice(0, CARD_GALLERY_MAX).map(proxiedImageUrl));
    for (const url of gallery ?? []) expect(url.startsWith("https://images.hive.blog/")).toBe(true);
  });

  it("is absent for one picture, none, or a card that shows a video", () => {
    expect(cardGalleryOf(pictures.slice(0, 1), null)).toBeUndefined();
    expect(cardGalleryOf([], null)).toBeUndefined();
    expect(cardGalleryOf(null, null)).toBeUndefined();
    expect(cardGalleryOf(undefined, null)).toBeUndefined();
    expect(cardGalleryOf(pictures, { provider: "youtube", id: "dQw4w9WgXcQ", url: "https://youtu.be/dQw4w9WgXcQ", name: "YouTube" })).toBeUndefined();
  });

  it("drops a picture the proxy cannot take, and repeats", () => {
    expect(cardGalleryOf(["javascript:alert(1)", pictures[0], pictures[0], pictures[1]], null)).toEqual([pictures[0], pictures[1]].map(proxiedImageUrl));
    expect(cardGalleryOf(["javascript:alert(1)", pictures[0]], null)).toBeUndefined();
  });
});

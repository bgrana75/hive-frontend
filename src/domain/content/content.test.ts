import { describe, expect, it } from "vitest";

import {
  appOf,
  bodyFingerprint,
  bodyImages,
  communityOf,
  contentImages,
  contentKindOf,
  MAX_IMAGES,
  MAX_TAGS,
  normaliseTags,
  SNAP_CONTAINERS,
  toMilliHbd,
  wordCount,
} from "./content";

describe("contentKindOf", () => {
  it("is a post for a root comment, a snap for a reply to a container, else null", () => {
    expect(contentKindOf("")).toBe("POST");
    for (const container of SNAP_CONTAINERS) expect(contentKindOf(container)).toBe("SNAP");
    expect(contentKindOf("alice")).toBeNull();
  });
});

describe("communityOf", () => {
  it("recognises community names only", () => {
    expect(communityOf("hive-124838")).toBe("hive-124838");
    expect(communityOf("photography")).toBeNull();
    expect(communityOf("hive-")).toBeNull();
    expect(communityOf("hive-12a")).toBeNull();
  });
});

describe("normaliseTags", () => {
  it("lower-cases, strips #, joins spaces, drops symbols and duplicates", () => {
    expect(normaliseTags(["Photography", "#travel", "  street art ", "photography", "c++", "español"])).toEqual([
      "photography",
      "travel",
      "street-art",
      "c",
      "español",
    ]);
  });

  it("drops community names, empty and over-long values, and non-strings", () => {
    expect(normaliseTags(["hive-170798", "", "###", "x".repeat(25), 42, null, "writing"])).toEqual(["writing"]);
  });

  it("merges aliases", () => {
    expect(normaliseTags(["photo", "photography", "pics"], { photo: "photography", pics: "photography" })).toEqual([
      "photography",
    ]);
  });

  it(`keeps at most ${MAX_TAGS}, in the author's order`, () => {
    const tags = Array.from({ length: 15 }, (_, index) => `tag${index}`);
    expect(normaliseTags(tags)).toEqual(tags.slice(0, MAX_TAGS));
  });

  it("gives no tags for anything but an array", () => {
    expect(normaliseTags("photography")).toEqual([]);
    expect(normaliseTags(null)).toEqual([]);
    expect(normaliseTags({ 0: "a" })).toEqual([]);
  });
});

describe("appOf", () => {
  it("splits name and version", () => {
    expect(appOf({ app: "peakd/2026.12.6" })).toEqual({ app: "peakd/2026.12.6", appName: "peakd" });
    expect(appOf({ app: " Ecency " })).toEqual({ app: "Ecency", appName: "ecency" });
  });

  it("is null when missing or not a string", () => {
    for (const metadata of [{}, { app: 7 }, { app: "  " }, null, "peakd", []]) {
      expect(appOf(metadata)).toEqual({ app: null, appName: null });
    }
    expect(appOf({ app: "/1.0" })).toEqual({ app: "/1.0", appName: null });
  });
});

describe("bodyImages and contentImages", () => {
  const body = [
    "Intro ![cover](https://img.example/a.jpg) text",
    '<img src="https://img.example/b.png" alt="b">',
    "https://img.example/c.webp",
    "a link https://example.com/page and [link](https://img.example/not-an-image.jpg)",
    "![again](https://img.example/a.jpg)",
  ].join("\n");

  it("finds markdown, html and bare image links, in order, once each", () => {
    expect(bodyImages(body)).toEqual([
      "https://img.example/a.jpg",
      "https://img.example/b.png",
      "https://img.example/c.webp",
    ]);
  });

  it("prefers json_metadata images, accepting InLeo's `images`", () => {
    expect(contentImages({ image: ["https://m.example/1.jpg", "nope", 3] }, body)).toEqual([
      "https://m.example/1.jpg",
    ]);
    expect(contentImages({ images: ["https://m.example/2.jpg"] }, body)).toEqual(["https://m.example/2.jpg"]);
  });

  it("falls back to the body and caps the list", () => {
    expect(contentImages({ image: [] }, body)).toHaveLength(3);
    const many = Array.from({ length: 20 }, (_, index) => `https://m.example/${index}.jpg`);
    expect(contentImages({ image: [...many, ...many] }, "")).toEqual(many.slice(0, MAX_IMAGES));
  });
});

describe("wordCount", () => {
  it("counts words of text, not markup, images or URLs", () => {
    expect(wordCount("Hello world, it's a test.")).toBe(5);
    expect(
      wordCount('<div class="text-justify">Two words</div>\n![alt text](https://x.example/a.jpg) https://x.example/page'),
    ).toBe(2);
    expect(wordCount("[click here](https://x.example) now")).toBe(3);
    expect(wordCount("")).toBe(0);
  });

  it("counts non-Latin scripts", () => {
    expect(wordCount("Planowaliśmy z żoną wyjazd")).toBe(4);
  });
});

describe("bodyFingerprint", () => {
  it("is equal for templated bodies that differ in numbers, links and mentions", () => {
    const a = bodyFingerprint("Day 12: 10,234 steps! Thanks @alice https://a.example/1");
    const b = bodyFingerprint("Day 13:  9,876 steps! Thanks @bob https://a.example/2");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it("differs for different text", () => {
    expect(bodyFingerprint("A walk in the park")).not.toBe(bodyFingerprint("A walk on the beach"));
  });
});

describe("toMilliHbd", () => {
  it("converts HafSQL numeric HBD text exactly", () => {
    expect(toMilliHbd("1.316")).toBe(BigInt(1316));
    expect(toMilliHbd("0.000")).toBe(BigInt(0));
    expect(toMilliHbd("12")).toBe(BigInt(12000));
    expect(toMilliHbd("123456789.123")).toBe(BigInt("123456789123"));
    expect(toMilliHbd(null)).toBe(BigInt(0));
  });

  it("refuses more precision than HBD has instead of rounding", () => {
    expect(() => toMilliHbd("1.2345")).toThrow();
  });
});

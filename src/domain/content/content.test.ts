import { describe, expect, it } from "vitest";

import {
  appOf,
  bodyFingerprint,
  bodyImages,
  communityOf,
  contentImages,
  contentKindOf,
  decodeEntities,
  EXCERPT_MAX_LENGTH,
  excerptOf,
  formatPayout,
  isPaidOut,
  MAX_IMAGES,
  MAX_TAGS,
  normaliseTags,
  payoutDisplay,
  SNAP_CONTAINERS,
  toMilliHbd,
  toPlainText,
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

describe("toPlainText", () => {
  it("drops markdown and HTML images, keeps the text around them", () => {
    expect(
      toPlainText('Before ![a photo](https://x.example/a.jpg "title") middle <img src="https://x.example/b.png" alt="b"> after'),
    ).toBe("Before middle after");
  });

  it("keeps link text and drops bare URLs and reference definitions", () => {
    expect(toPlainText("Read [my last post](https://peakd.com/@a/b) or https://x.example/page now")).toBe(
      "Read my last post or now",
    );
    expect(toPlainText("See [docs][1].\n\n[1]: https://x.example")).toBe("See docs.");
    expect(toPlainText("A claim [[1]](#ref-1) here")).toBe("A claim here");
  });

  it("removes HTML tags, comments and scripts", () => {
    expect(toPlainText("<center><b>Big</b> news</center><!-- hidden --><script>alert(1)</script><br/>end")).toBe(
      "Big news end",
    );
  });

  it("removes headings, quotes, list markers, emphasis and rules", () => {
    const body = "## **Title** here\n> quoted *text*\n- one\n2. two\n\n---\n~~old~~ __bold__ and snake_case";
    expect(toPlainText(body)).toBe("Title here quoted text one two old bold and snake_case");
  });

  it("flattens tables to their cell text", () => {
    const table = "| Activity | Value |\n| :--- | ---: |\n| **Distance:** | 4.74 km |";
    expect(toPlainText(table)).toBe("Activity Value Distance: 4.74 km");
  });

  it("drops fenced code blocks and unwraps inline code", () => {
    expect(toPlainText("Run `pnpm dev` first.\n```ts\nconst secret = 1;\n```\nThen open it.")).toBe(
      "Run pnpm dev first. Then open it.",
    );
    expect(toPlainText("Unclosed\n```\ncode to the end")).toBe("Unclosed");
  });

  it("keeps mentions and inline hashtags as text", () => {
    expect(toPlainText("Thanks @alice.bob for the #navidad tips")).toBe("Thanks @alice.bob for the #navidad tips");
  });

  it("decodes entities and markdown escapes after removing markup", () => {
    expect(toPlainText("Fish &amp; chips&nbsp;&#8212; &lt;b&gt; 2 \\* 3")).toBe("Fish & chips — <b> 2 * 3");
  });

  it("keeps non-Latin scripts", () => {
    expect(toPlainText("<center>**آج کا دن بہت اچھا رہا**</center>")).toBe("آج کا دن بہت اچھا رہا");
  });
});

describe("decodeEntities", () => {
  it("decodes named, decimal and hex references and leaves unknown ones", () => {
    expect(decodeEntities("&quot;a&quot; &#39;b&#x27; &hellip; &unknown; &#xD800; &#0;")).toBe(
      "\"a\" 'b' … &unknown; &#xD800; &#0;",
    );
  });
});

describe("excerptOf", () => {
  it("returns short text whole", () => {
    expect(excerptOf("Just a **short** note.")).toBe("Just a short note.");
  });

  it("cuts long text at a word boundary with an ellipsis", () => {
    const body = "word ".repeat(200);
    const excerpt = excerptOf(body);
    expect(excerpt.endsWith("word…")).toBe(true);
    expect(Array.from(excerpt).length).toBeLessThanOrEqual(EXCERPT_MAX_LENGTH + 1);
  });

  it("cuts a single very long word hard", () => {
    const excerpt = excerptOf("a".repeat(1000), 50);
    expect(excerpt).toBe(`${"a".repeat(50)}…`);
  });

  it("never splits an emoji", () => {
    const excerpt = excerptOf("😀".repeat(100), 10);
    expect(excerpt).toBe(`${"😀".repeat(10)}…`);
  });

  it("drops a trailing run of hashtags", () => {
    expect(excerptOf("Sunset at the beach #photography #travel #hive")).toBe("Sunset at the beach");
    expect(excerptOf("#only #tags")).toBe("");
  });

  it("starts a bilingual post with its first language", () => {
    const body = "English version first.\n\n---\n\nVersión en español después.";
    expect(excerptOf(body)).toBe("English version first. Versión en español después.");
  });

  it("is empty for a body that is only images", () => {
    expect(excerptOf("![](https://x.example/a.jpg)\n<center><img src='https://x.example/b.jpg'></center>")).toBe("");
  });
});

describe("payout display", () => {
  const created = new Date("2026-12-01T00:00:00Z");

  it("formats milli-HBD as dollars, keeping a third decimal under a cent", () => {
    expect(formatPayout(BigInt(14990), "en")).toBe("$14.99");
    expect(formatPayout(BigInt(0), "en")).toBe("$0.00");
    expect(formatPayout(BigInt(3), "en")).toBe("$0.003");
    expect(formatPayout(BigInt(1234567), "en")).toBe("$1,234.57");
  });

  it("is paid out seven days after creation", () => {
    expect(isPaidOut(created, new Date("2026-12-07T23:59:59Z"))).toBe(false);
    expect(isPaidOut(created, new Date("2026-12-08T00:00:00Z"))).toBe(true);
  });

  it("shows the pending amount before payout and the final amount after", () => {
    const content = { createdAt: created, pendingPayoutHbd: BigInt(2500), payoutHbd: BigInt(13240) };
    expect(payoutDisplay(content, new Date("2026-12-02T00:00:00Z"), "en")).toEqual({ amount: "$2.50", paidOut: false });
    expect(payoutDisplay(content, new Date("2026-12-09T00:00:00Z"), "en")).toEqual({ amount: "$13.24", paidOut: true });
  });
});

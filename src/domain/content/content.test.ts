import { describe, expect, it } from "vitest";

import {
  taggedCommunityOf,
  appOf,
  bodyFingerprint,
  bodyImages,
  communityOf,
  contentImages,
  contentKindOf,
  decodeEntities,
  displayedEditTime,
  EXCERPT_MAX_LENGTH,
  excerptOf,
  leadStillOf,
  leadVideoOf,
  formatPayout,
  isImageUrl,
  isPaidOut,
  MAX_IMAGES,
  MODERATION,
  moderationOf,
  payoutDaysLeft,
  PUBLIC_FEED_MODERATION_MASK,
  replyFingerprint,
  titleFingerprint,
  visibilityOf,
  MAX_TAGS,
  normaliseTags,
  payoutDisplay,
  SNAP_CONTAINERS,
  toMilliHbd,
  topicOf,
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

describe("topicOf", () => {
  it("gives a URL segment's tag in its stored form", () => {
    expect(topicOf("Photography")).toBe("photography");
    expect(topicOf("#travel")).toBe("travel");
    expect(topicOf("café")).toBe("café");
  });

  it("is null for anything that is not a tag", () => {
    expect(topicOf("%%")).toBeNull();
    expect(topicOf("hive-167922")).toBeNull();
    expect(topicOf("x".repeat(100))).toBeNull();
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

  const [a, b, c] = ["https://img.example/a.jpg", "https://img.example/b.png", "https://img.example/c.webp"];

  it("takes metadata's first image as the cover, then the body's pictures in body order", () => {
    // The cover is one of the body's pictures: first, and not repeated.
    expect(contentImages({ image: [c, a, b] }, body)).toEqual([c, a, b]);
    expect(contentImages({ image: [b] }, body)).toEqual([b, a, c]);
    // The metadata's other entries do not reorder the body.
    expect(contentImages({ image: [a, c, b] }, body)).toEqual([a, b, c]);
  });

  it("keeps a valid cover that is not in the body (a video's thumbnail), skipping invalid entries; InLeo's `images` too", () => {
    expect(contentImages({ image: ["nope", 3, "https://m.example/1.jpg"] }, body)).toEqual(["https://m.example/1.jpg", a, b, c]);
    expect(contentImages({ images: ["https://m.example/2.jpg"] }, body)).toEqual(["https://m.example/2.jpg", a, b, c]);
  });

  it("without a metadata cover, the body's pictures; without body pictures, the metadata list", () => {
    expect(contentImages({ image: [] }, body)).toEqual([a, b, c]);
    expect(contentImages(null, body)).toEqual([a, b, c]);
    expect(contentImages({ image: ["https://m.example/1.jpg", "https://m.example/2.jpg", "https://m.example/1.jpg"] }, "no pictures")).toEqual([
      "https://m.example/1.jpg",
      "https://m.example/2.jpg",
    ]);
  });

  it("caps the list and drops duplicates", () => {
    const many = Array.from({ length: 20 }, (_, index) => `https://m.example/${index}.jpg`);
    expect(contentImages({ image: [...many, ...many] }, "")).toEqual(many.slice(0, MAX_IMAGES));
    const manyInBody = many.map((url) => `![](${url})`).join("\n");
    expect(contentImages({ image: [many[5]] }, manyInBody)).toEqual([many[5], ...many.filter((url) => url !== many[5])].slice(0, MAX_IMAGES));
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

// As 3Speak's app writes a post today (2026-12): the player URL on its own line, a footer below.
const THREESPEAK_POST = [
  "https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef",
  "",
  "Olá sejam bem vindo ao canal",
  "",
  "---",
  "▶ [Watch on 3speak.tv](https://3speak.tv/@vitorinov1deos/relquia-78)",
  "",
  "[![](https://3speak.tv/banners/vitorinov1deos.png)](https://3speak.tv/user/vitorinov1deos)",
].join("\n");

describe("leadStillOf", () => {
  const THUMB = "https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image";
  it("is the stored image when the body leads with a video and does not show that image itself", () => {
    expect(leadStillOf(THREESPEAK_POST, THUMB)).toBe(THUMB);
  });
  it("is null otherwise: no image, no lead video, or a picture the body shows further down", () => {
    expect(leadStillOf(THREESPEAK_POST, null)).toBeNull();
    expect(leadStillOf("Just words", THUMB)).toBeNull();
    expect(leadStillOf(`https://youtu.be/dQw4w9WgXcQ\n\n![](${THUMB})`, THUMB)).toBeNull();
  });
});

describe("leadVideoOf", () => {
  it("finds the video a 3Speak post leads with, before its channel banner", () => {
    expect(leadVideoOf(THREESPEAK_POST)).toBe("https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef");
  });

  it("takes the real forms: old 3Speak links, YouTube alone on a line, iframes and video files", () => {
    expect(leadVideoOf("Intro text\n\nhttps://3speak.tv/watch?v=ahmadmanga/getting-good-monsters-with-642\n")).toBe(
      "https://3speak.tv/watch?v=ahmadmanga/getting-good-monsters-with-642",
    );
    expect(leadVideoOf("Look:\n<https://www.youtube.com/watch?v=dQw4w9WgXcQ>")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(leadVideoOf('kickflip\n<iframe src="https://ipfs.skatehive.app/ipfs/bafybeiabc" allowfullscreen></iframe>')).toBe(
      "https://ipfs.skatehive.app/ipfs/bafybeiabc",
    );
    expect(leadVideoOf('<video src="//ipfs.hivetasks.com/ipfs/QmVideo" controls></video>')).toBe("https://ipfs.hivetasks.com/ipfs/QmVideo");
    expect(leadVideoOf("Poem\n[Watch clip](https://media.liketu.social/liketu/clips/a/clip-x/play_480p.mp4)")).toBe(
      "https://media.liketu.social/liketu/clips/a/clip-x/play_480p.mp4",
    );
  });

  it("is null when a picture comes first, or the video is only mentioned in text", () => {
    expect(leadVideoOf("![cover](https://images.hive.blog/a.jpg)\n\nhttps://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(leadVideoOf("See https://youtu.be/dQw4w9WgXcQ for more")).toBeNull();
    expect(leadVideoOf("[my video](https://youtu.be/dQw4w9WgXcQ)")).toBeNull();
    expect(leadVideoOf("https://vimeo.com/123456\n")).toBeNull();
    expect(leadVideoOf("Just words.")).toBeNull();
  });
});

describe("excerptOf", () => {
  it("leaves out the lines that only link to the video", () => {
    expect(excerptOf(THREESPEAK_POST)).toBe("Olá sejam bem vindo ao canal");
    expect(excerptOf("https://play.3speak.tv/embed?v=teamhumble/6lhenut9\n\n*[▶ Watch Video](https://play.3speak.tv/embed?v=teamhumble/6lhenut9)*\n\n---\n\nthe italians")).toBe(
      "the italians",
    );
    expect(excerptOf("Poem\n[Watch clip](https://media.liketu.social/liketu/clips/a/clip-x/play_480p.mp4)")).toBe("Poem");
    expect(excerptOf("Snap text\n\n---\n▶ [Watch on 3speak.tv](https://3speak.tv/shorts?v=winanda/the-secret-storm-wont-tear-773)")).toBe("Snap text");
  });

  it("keeps other link lines and links inside text", () => {
    expect(excerptOf("[Read the docs](https://example.com/docs)")).toBe("Read the docs");
    expect(excerptOf("I said [watch on 3speak](https://3speak.tv/@a/b) yesterday")).toBe("I said watch on 3speak yesterday");
  });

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

  it("writes a bare $ before the number in every language, never US$, with the reader's separators", () => {
    expect(formatPayout(BigInt(1340), "en")).toBe("$1.34");
    for (const locale of ["pt-BR", "es"]) {
      expect(formatPayout(BigInt(1340), locale)).toBe("$1,34");
      expect(formatPayout(BigInt(0), locale)).toBe("$0,00");
      expect(formatPayout(BigInt(3), locale)).toBe("$0,003");
      expect(formatPayout(BigInt(12345678), locale)).toBe("$12.345,68");
    }
    expect(formatPayout(BigInt(1234567), "pt-BR")).toBe("$1.234,57");
    // Spanish groups thousands only from five digits (CLDR's minimum grouping), as the reader expects.
    expect(formatPayout(BigInt(1234567), "es")).toBe("$1234,57");
    expect(formatPayout(BigInt(-1340), "en")).toBe("-$1.34");
  });

  it("is paid out seven days after creation", () => {
    expect(isPaidOut(created, new Date("2026-12-07T23:59:59Z"))).toBe(false);
    expect(isPaidOut(created, new Date("2026-12-08T00:00:00Z"))).toBe(true);
  });

  it("shows the pending amount before payout and the final amount after", () => {
    const content = { createdAt: created, pendingPayoutHbd: BigInt(2500), payoutHbd: BigInt(13240) };
    expect(payoutDisplay(content, new Date("2026-12-02T00:00:00Z"))).toEqual({ paidOut: false, milliHbd: 2500 });
    expect(payoutDisplay(content, new Date("2026-12-09T00:00:00Z"))).toEqual({ paidOut: true, milliHbd: 13240 });
  });
});

describe("replyFingerprint", () => {
  it("matches replies that open the same way and vary later", () => {
    const a = replyFingerprint(
      "Congrats on providing **Proof of Activity** via your Actifit report! You have been rewarded 81.765 AFIT tokens for 8499 activity",
    );
    const b = replyFingerprint(
      "Congrats on providing **Proof of Activity** via your Actifit report! You have been rewarded 43.4 AFIT tokens, and a 2.5% upvote",
    );
    expect(a).toBe(b);
  });

  it("tells different openings apart", () => {
    expect(replyFingerprint("Great photos, the second one is my favourite")).not.toBe(
      replyFingerprint("Thanks for sharing this, I learned a lot today"),
    );
  });
});

describe("titleFingerprint", () => {
  it("blanks dates and numbers so a daily series matches", () => {
    expect(titleFingerprint("HiveGrove Campfire — Dec 20, 2026")).toBe("hivegrove campfire #");
    expect(titleFingerprint("HiveGrove Campfire — Dec 21, 2026")).toBe("hivegrove campfire #");
    expect(titleFingerprint("Curangel curation compilation December 19, 2026")).toBe("curangel curation compilation #");
    expect(titleFingerprint("Mi informe de Actifit: 19 de diciembre")).toBe("mi informe de actifit # de #");
    expect(titleFingerprint("Sunday Funday: December 20th, 2026")).toBe("# funday #");
  });

  it("keeps letters of any script", () => {
    expect(titleFingerprint("Đồng hồ treo tường 2026")).toBe("đồng hồ treo tường #");
  });

  it("is null when too few letters are left to compare", () => {
    expect(titleFingerprint("")).toBeNull();
    expect(titleFingerprint("12/20/2026")).toBeNull();
    expect(titleFingerprint("🎄🎄 Dec 20 🎄")).toBeNull();
  });
});

describe("moderationOf and the public-feed mask", () => {
  const clean = {
    isMuted: false,
    mutedReasons: 0,
    isHidden: false,
    authorGrayed: false,
    authorRole: null,
    authorOnMuteList: false,
  };

  it("is 0 for an item nothing is wrong with, or that hivemind does not know", () => {
    expect(moderationOf(clean)).toBe(0);
    expect(moderationOf({ ...clean, isMuted: null, mutedReasons: null, isHidden: null, authorGrayed: null })).toBe(0);
  });

  it("keeps hivemind's stored reasons with their bridge numbering", () => {
    expect(moderationOf({ ...clean, isMuted: true, mutedReasons: 1 })).toBe(MODERATION.communityMute);
    expect(moderationOf({ ...clean, isMuted: true, mutedReasons: 2 })).toBe(MODERATION.communityType);
    expect(moderationOf({ ...clean, isMuted: true, mutedReasons: 4 })).toBe(MODERATION.mutedParent);
  });

  it("counts a muted post without a reason as a moderator mute", () => {
    expect(moderationOf({ ...clean, isMuted: true, mutedReasons: 0 })).toBe(MODERATION.communityMute);
  });

  it("adds the author's standing, hidden and the shared mute lists", () => {
    expect(moderationOf({ ...clean, authorGrayed: true })).toBe(MODERATION.lowReputation);
    expect(moderationOf({ ...clean, authorRole: -2 })).toBe(MODERATION.mutedRole);
    expect(moderationOf({ ...clean, authorRole: 4 })).toBe(0);
    expect(moderationOf({ ...clean, isHidden: true })).toBe(MODERATION.hidden);
    expect(moderationOf({ ...clean, authorOnMuteList: true })).toBe(MODERATION.muteList);
  });

  it("hides every reason from a public feed", () => {
    expect(PUBLIC_FEED_MODERATION_MASK).toBe(127);
    for (const bit of Object.values(MODERATION)) expect(bit & PUBLIC_FEED_MODERATION_MASK).toBe(bit);
  });
});

describe("visibilityOf (the moderation display rule)", () => {
  it("shows content with no moderation and no NSFW mark", () => {
    expect(visibilityOf(0, false)).toEqual({ hidden: false, reasons: [] });
    expect(visibilityOf(null, false)).toEqual({ hidden: false, reasons: [] });
  });

  it("hides on every moderation reason, listing them in a fixed order, NSFW last", () => {
    expect(visibilityOf(MODERATION.muteList | MODERATION.communityMute, true)).toEqual({
      hidden: true,
      reasons: ["communityMute", "muteList", "nsfw"],
    });
    expect(visibilityOf(MODERATION.lowReputation, false)).toEqual({ hidden: true, reasons: ["lowReputation"] });
  });

  it("hides NSFW content on its own", () => {
    expect(visibilityOf(0, true)).toEqual({ hidden: true, reasons: ["nsfw"] });
  });
});

describe("payoutDaysLeft", () => {
  const created = new Date("2026-12-14T12:00:00Z");
  it("counts whole days left in the 7-day window, 0 on the last day, null after", () => {
    expect(payoutDaysLeft(created, new Date("2026-12-14T13:00:00Z"))).toBe(6);
    expect(payoutDaysLeft(created, new Date("2026-12-21T01:00:00Z"))).toBe(0);
    expect(payoutDaysLeft(created, new Date("2026-12-21T12:00:01Z"))).toBeNull();
  });
});

describe("displayedEditTime", () => {
  const created = new Date("2026-12-14T12:00:00Z");
  it("ignores no edit and a quick re-save, shows a real edit", () => {
    expect(displayedEditTime(created, null)).toBeNull();
    expect(displayedEditTime(created, new Date("2026-12-14T12:00:30Z"))).toBeNull();
    expect(displayedEditTime(created, new Date("2026-12-14T15:00:00Z"))).toBe("2026-12-14T15:00:00.000Z");
  });
});

describe("isImageUrl", () => {
  it("knows image links by extension or by a Hive image host", () => {
    expect(isImageUrl("https://example.com/a/b.JPG?x=1")).toBe(true);
    expect(isImageUrl("https://images.hive.blog/DQm123/photo")).toBe(true);
    expect(isImageUrl("https://example.com/page")).toBe(false);
    expect(isImageUrl("javascript:alert(1)//.png")).toBe(false);
  });
});

describe("taggedCommunityOf", () => {
  it("is the first community name in the tags, lower case", () => {
    expect(taggedCommunityOf(["hive-178315", "snaps"])).toBe("hive-178315");
    expect(taggedCommunityOf(["sportsblock", "game-alert", "sportsbites", "HIVE-115814"])).toBe("hive-115814");
    expect(taggedCommunityOf(["3speak", " hive-181335 ", "hive-1"])).toBe("hive-181335");
  });

  it("is null when no tag is a community, or the tags are not a list", () => {
    expect(taggedCommunityOf(["ecency", "waves"])).toBeNull();
    expect(taggedCommunityOf(["hive", "hive-", "hive-12a"])).toBeNull();
    expect(taggedCommunityOf("hive-178315")).toBeNull();
    expect(taggedCommunityOf(null)).toBeNull();
  });
});

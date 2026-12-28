import { isTag, type ChildNode, type Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { describe, expect, it } from "vitest";

import { IMAGE_PROXY_ORIGIN, proxiedImageUrl } from "@/domain/media/media";

import { EXTERNAL_REL, linkTarget, linkifyText, prepareSource, renderBody, type RenderVariant } from "./content-renderer";

const html = (body: string, variant: RenderVariant = "post") => renderBody(body, { variant });

/** Every element of a rendered body, for structural assertions. */
function elements(output: string): Element[] {
  const found: Element[] = [];
  const walk = (nodes: ChildNode[]) => {
    for (const node of nodes) {
      if (!isTag(node)) continue;
      found.push(node);
      walk(node.children);
    }
  };
  walk(parseDocument(output).children);
  return found;
}

const IMAGE = "https://files.peakd.com/file/peakd-hive/alice/photo.jpg";
const PROXIED = proxiedImageUrl(IMAGE) ?? "";

describe("renderBody: markdown and Hive's dialect", () => {
  it("renders markdown with single newlines as line breaks", () => {
    expect(html("**bold** and _em_\nnext line")).toBe("<p><strong>bold</strong> and <em>em</em><br />\nnext line</p>");
  });

  it("shifts headings below the page's own (post h1 → h2, comment h1 → h3)", () => {
    expect(html("# Title\n## Sub")).toContain("<h2>Title</h2>");
    expect(html("# Title\n## Sub")).toContain("<h3>Sub</h3>");
    expect(html("# Title", "comment")).toContain("<h3>Title</h3>");
    expect(html("###### Deep")).toContain("<h6>Deep</h6>");
  });

  it("parses markdown inside <center> and <div> wrappers", () => {
    const out = html(`<center>\n![a cat](${IMAGE})\n</center>`);
    const [wrapper] = elements(out).filter((el) => el.name === "div");
    expect(wrapper.attribs.class).toBe("hc-center");
    const [img] = elements(out).filter((el) => el.name === "img");
    expect(img.attribs.src).toBe(`${PROXIED}&width=724`);
    expect(out).not.toContain("![");
  });

  it("leaves wrapper tags inside code alone", () => {
    expect(prepareSource("```\n<center>\n```")).toBe("```\n<center>\n```");
    expect(prepareSource("use `<center>` here")).toBe("use `<center>` here");
  });

  it("keeps fenced code as code, without links or mentions", () => {
    const out = html("```\n@alice #tag https://example.com <b>x</b>\n```");
    expect(out).toContain("<pre><code>@alice #tag https://example.com &lt;b&gt;x&lt;/b&gt;\n</code></pre>");
  });

  it("wraps tables in their own scrolling box", () => {
    const out = html("| a | b |\n|---|---|\n| 1 | 2 |");
    expect(out.startsWith('<div class="hc-table"><table>')).toBe(true);
  });

  it("maps legacy classes and alignment to ours and drops the rest", () => {
    const out = html('<div class="pull-right evil">x</div><p align="center">y</p><div class="text-justify">z</div>');
    const classes = elements(out).flatMap((el) => (el.attribs.class ? [el.attribs.class] : []));
    expect(classes).toEqual(["hc-pull-right", "hc-center", "hc-justify"]);
  });

  it("strips HTML comments", () => {
    expect(html("a <!-- secret --> b")).toBe("<p>a  b</p>");
  });
});

describe("renderBody: images", () => {
  it("sends every image through the proxy, lazy, with a 1x/2x srcset", () => {
    const [img] = elements(html(`![a cat](${IMAGE})`)).filter((el) => el.name === "img");
    expect(img.attribs.src).toBe(`${PROXIED}&width=724`);
    expect(img.attribs.srcset).toBe(`${PROXIED}&width=724 724w, ${PROXIED}&width=1448 1448w`);
    expect(img.attribs.loading).toBe("lazy");
    expect(img.attribs.alt).toBe("a cat");
  });

  it("turns a bare image link into the image", () => {
    const tags = elements(html(`Look:\n${IMAGE}`)).map((el) => el.name);
    expect(tags).toEqual(["p", "br", "img"]);
  });

  it("keeps the author's width and height so the space is reserved", () => {
    const [img] = elements(html(`<img src="${IMAGE}" width="640" height="480" style="x">`)).filter((el) => el.name === "img");
    expect(img.attribs.width).toBe("640");
    expect(img.attribs.height).toBe("480");
    expect(img.attribs.style).toBeUndefined();
  });

  it("drops images that cannot be proxied", () => {
    expect(html('<img src="/relative.png"><img src="data:image/png;base64,AA=="><img src="javascript:x">')).toBe("");
  });

  it("uses the comment size for comments", () => {
    expect(html(`![](${IMAGE})`, "comment")).toContain("width=640");
  });

  it("floats an image aligned left or right", () => {
    const [img] = elements(html(`<img src="${IMAGE}" align="right">`)).filter((el) => el.name === "img");
    expect(img.attribs.class).toBe("hc-pull-right");
  });
});

describe("renderBody: links", () => {
  it("opens external links safely", () => {
    const [a] = elements(html("[site](https://example.com/page)")).filter((el) => el.name === "a");
    expect(a.attribs).toEqual({ href: "https://example.com/page", rel: EXTERNAL_REL, target: "_blank" });
  });

  it("rewrites other Hive front-ends to our own pages", () => {
    const out = html(
      "[a](https://peakd.com/hive-1/@alice/my-post) [b](https://ecency.com/@bob) [c](https://hive.blog/trending/photography) [d](https://www.inleo.io/@carol/x-1)",
    );
    const links = elements(out).filter((el) => el.name === "a");
    expect(links.map((a) => a.attribs.href)).toEqual(["/@alice/my-post", "/@bob", "/t/photography", "/@carol/x-1"]);
    expect(links.every((a) => a.attribs.target === undefined && a.attribs.rel === undefined)).toBe(true);
  });

  it("maps relative Hive paths, and resolves the rest against hive.blog", () => {
    expect(linkTarget("/@alice/my-post")).toEqual({ href: "/@alice/my-post", kind: "internal" });
    expect(linkTarget("/faq.html")).toEqual({ href: "https://hive.blog/faq.html", kind: "external" });
  });

  it("prefixes in-page anchors and ids so they cannot clobber the page", () => {
    const out = html('<a href="#notes">jump</a> <a id="main" name="x">here</a>');
    const [jump, here] = elements(out).filter((el) => el.name === "a");
    expect(jump.attribs.href).toBe("#hc-notes");
    expect(here.attribs.id).toBe("hc-main");
  });

  it("links bare URLs but not bare domains or emails", () => {
    expect(html("see https://example.com now")).toContain('<a href="https://example.com/"');
    expect(html("see example.com or me@example.com")).not.toContain("<a");
  });
});

describe("linkifyText: mentions and tags", () => {
  const rendered = (text: string) => html(text);

  it("links @mentions to profiles and #tags to topics", () => {
    const out = rendered("Thanks @alice and @Bob.Smith-1. See #photography, #Travel!");
    const links = elements(out).filter((el) => el.name === "a");
    expect(links.map((a) => a.attribs.href)).toEqual(["/@alice", "/@bob.smith-1", "/t/photography", "/t/travel"]);
    expect(out).toContain("@Bob.Smith-1</a>.");
  });

  it("ignores emails, invalid names, numbers and text inside links or code", () => {
    expect(rendered("mail me@alice.com, @ab, @-bad, #1, #123abc")).not.toContain("<a");
    expect(rendered("[hello @alice](https://example.com)")).not.toContain('href="/@alice"');
    expect(rendered("`@alice #tag`")).not.toContain("<a");
  });

  it("returns the text untouched when there is nothing to link", () => {
    expect(linkifyText("plain")).toHaveLength(1);
  });
});

describe("renderBody: embeds", () => {
  const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

  it("turns a video link on its own line into a click-to-load facade", () => {
    const out = html(`Watch:\n${YOUTUBE}\nmore`);
    const [facade] = elements(out).filter((el) => el.attribs.class === "hc-embed");
    expect(facade.name).toBe("a");
    expect(facade.attribs["data-embed"]).toBe("youtube");
    expect(facade.attribs["data-embed-id"]).toBe("dQw4w9WgXcQ");
    // No words of the site's own: the browser names the facade in the reader's language.
    expect(facade.attribs["aria-label"]).toBeUndefined();
    expect(facade.attribs.href).toBe(YOUTUBE);
    // The still comes through the image proxy, never from YouTube on page view.
    const [still] = elements(out).filter((el) => el.name === "img");
    expect(still.attribs.src.startsWith(`${IMAGE_PROXY_ORIGIN}/p/`)).toBe(true);
    expect(out).not.toContain("<iframe");
  });

  it("keeps a video link inside a sentence as a plain link", () => {
    const out = html(`I liked ${YOUTUBE} a lot`);
    expect(out).not.toContain("hc-embed");
    expect(out).toContain(`href="${YOUTUBE}"`);
  });

  it("replaces YouTube and 3Speak iframes with facades and other iframes with links", () => {
    const out = html(
      '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?start=30"></iframe>\n\n<iframe src="https://3speak.tv/embed?v=alice/abcd1234"></iframe>\n\n<iframe src="https://player.vimeo.com/video/1"></iframe>',
    );
    const facades = elements(out).filter((el) => el.attribs.class === "hc-embed");
    expect(facades.map((el) => [el.attribs["data-embed"], el.attribs["data-embed-id"]])).toEqual([
      ["youtube", "dQw4w9WgXcQ?start=30"],
      ["3speak", "alice/abcd1234"],
    ]);
    expect(out).toContain('<a href="https://player.vimeo.com/video/1" rel="nofollow noopener noreferrer ugc" target="_blank">');
  });

  describe("video files (Skatehive, PeakD, Liketu)", () => {
    const SKATEHIVE = "https://ipfs.skatehive.app/ipfs/bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme";
    const facadesOf = (out: string) => elements(out).filter((el) => el.attribs.class === "hc-embed");

    it("turns Skatehive's iframe (as its app writes it) into a video facade, without the bare link", () => {
      const body = `Gm Gm família !!\nFlip for restart 🛹\n<iframe src="${SKATEHIVE}" \n    title="Gm Gm família"\n    width="100%" \n    height="400"\n    frameborder="0"\n    loading="lazy"\n    allowfullscreen>\n</iframe>\n`;
      const out = html(body);
      const [facade] = facadesOf(out);
      expect(facade.attribs).toMatchObject({ href: SKATEHIVE, "data-embed": "video", "data-embed-id": SKATEHIVE });
      expect(facadesOf(out)).toHaveLength(1);
      // No visible URL text and nothing that loads on page view.
      expect(out.split(SKATEHIVE).length - 1).toBe(2);
      expect(out).not.toMatch(/<(iframe|video|img)\b/);
      expect(out).toContain("Flip for restart");
    });

    it("turns PeakD's <video> and a <video><source> into facades", () => {
      const peakd = "https://ipfs.hivetasks.com/ipfs/bafybeighe3arsdenniknnjmv6lnjuolqez6mttey364suq2vddhse5io74";
      const out = html(`<video src="${peakd}" controls></video>\n\n<video controls><source src="${SKATEHIVE}" type="video/mp4"></video>`);
      expect(facadesOf(out).map((el) => [el.attribs["data-embed"], el.attribs["data-embed-id"]])).toEqual([
        ["video", peakd],
        ["video", SKATEHIVE],
      ]);
    });

    it("turns a link to a video file on its own line into a facade, whatever its wording", () => {
      const clip = "https://media.liketu.social/liketu/clips/alice/clip-abc/play_480p.mp4";
      const out = html(`🎬 Clip · 0:44\n[Watch clip](${clip})\nTags: #poetry`);
      const [facade] = facadesOf(out);
      expect(facade.attribs["data-embed-id"]).toBe(clip);
      expect(out).not.toContain("Watch clip");
    });

    it("keeps a bare gateway link a link: the same gateways serve images by CID", () => {
      const out = html(`${SKATEHIVE}`);
      expect(facadesOf(out)).toHaveLength(0);
      expect(out).toContain(`href="${SKATEHIVE}"`);
    });

    it("keeps videos on other hosts as links, and a video file inside a sentence as a link", () => {
      const out = html(
        '<iframe src="https://gateway.pinata.cloud/ipfs/bafybeiabc"></iframe>\n\n<video src="https://example.com/movie.mp4"></video>\n\nhttps://example.com/clip.mp4\n\nSee https://media.liketu.social/a/play.mp4 here',
      );
      expect(facadesOf(out)).toHaveLength(0);
      expect(out).toContain('href="https://gateway.pinata.cloud/ipfs/bafybeiabc"');
      expect(out).toContain('href="https://example.com/movie.mp4"');
      expect(out).toContain('href="https://media.liketu.social/a/play.mp4"');
    });

    it("refuses lookalike hosts and plain http", () => {
      const out = html(
        '<iframe src="https://ipfs.skatehive.app.evil.example/ipfs/x"></iframe>\n\n<iframe src="http://ipfs.skatehive.app/ipfs/x"></iframe>\n\n<iframe src="https://evil.example/?u=ipfs.skatehive.app"></iframe>',
      );
      expect(facadesOf(out)).toHaveLength(0);
    });
  });

  describe("3Speak", () => {
    // As 3Speak's app writes a post today (2026-12): the player URL on its own line, a footer below.
    const POST = [
      "https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef",
      "",
      "Olá sejam bem vindo ao canal",
      "",
      "---",
      "▶ [Watch on 3speak.tv](https://3speak.tv/@vitorinov1deos/relquia-78)",
      "",
      "[![](https://3speak.tv/banners/vitorinov1deos.png)](https://3speak.tv/user/vitorinov1deos)",
    ].join("\n");

    it("makes the player line a facade with an Open on 3Speak link, and drops the duplicate Watch line", () => {
      const out = html(POST);
      const [facade] = elements(out).filter((el) => el.attribs.class === "hc-embed");
      expect(facade.attribs["data-embed"]).toBe("3speak");
      expect(facade.attribs["data-embed-id"]).toBe("vitorinov1deos/oinu4gef");
      expect(facade.attribs.href).toBe("https://play.3speak.tv/watch?v=vitorinov1deos/oinu4gef");
      const [source] = elements(out).filter((el) => el.attribs.class === "hc-embed-source");
      expect(source.attribs).toMatchObject({ href: "https://play.3speak.tv/watch?v=vitorinov1deos/oinu4gef", rel: EXTERNAL_REL, target: "_blank" });
      // Only the provider's name: RenderedBody words the link in the reader's language.
      expect(out).toContain(">3Speak</a>");
      expect(out).not.toMatch(/Watch on 3speak/i);
      expect(out).not.toContain("play.3speak.tv/embed");
      expect(out).toContain("Olá sejam bem vindo ao canal");
      // The channel banner stays.
      expect(out).toContain('href="https://3speak.tv/user/vitorinov1deos"');
    });

    it("plays old forms too: a 3speak.tv/watch link and an iframe", () => {
      const out = html(
        "https://3speak.tv/watch?v=ahmadmanga/getting-good-monsters-with-642\n\n<iframe src=\"https://3speak.tv/embed?v=alice/abcd1234\"></iframe>",
      );
      expect(elements(out).filter((el) => el.attribs.class === "hc-embed").map((el) => el.attribs["data-embed-id"])).toEqual([
        "ahmadmanga/getting-good-monsters-with-642",
        "alice/abcd1234",
      ]);
    });

    it("keeps a Watch on 3speak line when the body has no 3Speak player, and a Watch line inside other text", () => {
      expect(html("▶ [Watch on 3speak.tv](https://3speak.tv/@a/b)")).toContain("Watch on 3speak.tv");
      const out = html("https://play.3speak.tv/embed?v=alice/abcd1234\n\nI said: [Watch on 3speak.tv](https://3speak.tv/@a/b) please");
      expect(out).toContain("Watch on 3speak.tv");
    });

    it("drops the Watch line inside a paragraph without leaving a stray break", () => {
      const out = html("https://play.3speak.tv/embed?v=alice/abcd1234\n\nFirst line\n▶ [Watch on 3speak.tv](https://3speak.tv/@alice/x)\nLast line");
      expect(out).toContain("<p>First line<br />\nLast line</p>");
    });

    it("drops the rule 3Speak writes above the Watch line (a short's trailer), keeping a rule elsewhere", () => {
      const short = html(
        "## Church on fireee lol\n\nhttps://play.3speak.tv/embed?v=dilshadi4/5u3xu7ku\n\nEnjoy with belief and values.\n\n---\n▶ [Watch on 3speak.tv](https://3speak.tv/shorts?v=dilshadi4/church-on-fireee-lol-239)",
      );
      expect(short).not.toMatch(/<hr|Watch on 3speak/);
      expect(short).toContain("Enjoy with belief and values.");
      expect(html("https://play.3speak.tv/embed?v=alice/abcd1234\n\nOne\n\n---\n\nTwo")).toContain("<hr");
      expect(html("No player\n\n---")).toContain("<hr");
    });
  });

  it("puts a lead still on the first facade only, whole, through the proxy; a video's own still wins", () => {
    const still = "https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image";
    const out = renderBody("https://play.3speak.tv/embed?v=alice/abcd1234\n\nhttps://play.3speak.tv/embed?v=alice/efgh5678", { variant: "post", leadStill: still });
    const stills = elements(out).filter((el) => el.name === "img");
    expect(stills).toHaveLength(1);
    expect(stills[0].attribs.class).toBe("hc-embed-thumb hc-embed-thumb-whole");
    expect(stills[0].attribs.src).toMatch(/^https:\/\/images\.hive\.blog\/p\//);
    const youtube = renderBody("https://youtu.be/dQw4w9WgXcQ", { variant: "post", leadStill: still });
    expect(elements(youtube).find((el) => el.name === "img")?.attribs.class).toBe("hc-embed-thumb");
  });

  it("leaves the lead video out for a watch page, keeping later videos and dropping 3Speak's Watch line", () => {
    const body =
      "https://play.3speak.tv/embed?v=alice/abcd1234\n\nAbout the video.\n\nhttps://youtu.be/dQw4w9WgXcQ\n\n---\n▶ [Watch on 3speak.tv](https://3speak.tv/watch?v=alice/abcd1234)";
    const out = renderBody(body, { variant: "post", leadStill: "https://images.hive.blog/DQmTUAdiYEa3FPodTeQnsoKaAY4P21PGwCPH2dTpoemHzKL/image", withoutLeadVideo: true });
    const facades = elements(out).filter((el) => el.name === "a" && el.attribs["data-embed"]);
    expect(facades.map((el) => el.attribs["data-embed"])).toEqual(["youtube"]);
    expect(out).toContain("About the video.");
    expect(out).not.toMatch(/Watch on 3speak|<hr|hc-embed-thumb-whole/);
    expect(elements(renderBody(body, { variant: "post" })).filter((el) => el.attribs["data-embed"])).toHaveLength(2);
  });

  it("never keeps embed attributes an author wrote", () => {
    const out = html('<a href="https://example.com" data-embed="youtube" data-embed-id="x" class="hc-embed">x</a>');
    expect(out).not.toContain("data-embed");
    expect(out).not.toContain("hc-embed");
  });
});

/**
 * XSS vectors (OWASP cheat sheet, mXSS classics, Hive-specific tricks). Each output is checked
 * structurally: only allowed elements, no event handlers or styles, every URL safe.
 */
const XSS_VECTORS = [
  "<script>alert(1)</script>",
  "<scr<script>ipt>alert(1)</scr</script>ipt>",
  "<img src=x onerror=alert(1)>",
  `<img src="${IMAGE}" onerror="alert(1)" onload="alert(2)">`,
  "[click](javascript:alert(1))",
  "[click](JaVaScRiPt:alert(1))",
  '<a href="javascript:alert(1)">x</a>',
  '<a href=" &#106;avascript:alert(1)">x</a>',
  '<a href="java&#x09;script:alert(1)">x</a>',
  '<a href="&#x6A;&#x61;&#x76;&#x61;&#x73;&#x63;&#x72;&#x69;&#x70;&#x74;:alert(1)">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>',
  "![x](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)",
  '<a href="https://example.com" onclick="alert(1)" onmouseover="alert(2)">x</a>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  "<svg onload=alert(1)>",
  "<svg><script>alert(1)</script></svg>",
  "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>",
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
  "<style>body{display:none}</style>",
  '<div style="position:fixed;inset:0;background:red">cover</div>',
  '<form action="https://evil.example"><input name="password"><button>Go</button></form>',
  '<object data="https://evil.example/x.swf"></object><embed src="https://evil.example/x.swf">',
  '<meta http-equiv="refresh" content="0;url=https://evil.example">',
  '<base href="https://evil.example/">',
  '<link rel="stylesheet" href="https://evil.example/x.css">',
  "<details open ontoggle=alert(1)><summary>x</summary></details>",
  "<textarea><img src=x onerror=alert(1)></textarea>",
  '<template><img src=x onerror=alert(1)></template>',
  `![x" onerror="alert(1)](${IMAGE})`,
  `<img src="${IMAGE}" srcset="https://evil.example/a.png 2x">`,
  '<a href="//evil.example">protocol relative</a>',
  '<video src="https://evil.example/v.mp4" autoplay onplay="alert(1)"></video>',
  '<p><a href="https://example.com"><a href="javascript:alert(1)">nested</a></a></p>',
  "<!-- <script>alert(1)</script> -->",
  '<div id="main" class="x" data-x="1" aria-hidden="true" tabindex="1" contenteditable>t</div>',
  '<img src="https://images.hive.blog/0x0/javascript:alert(1)">',
  '<a href="https://example.com" style="display:block;position:absolute;inset:0">overlay</a>',
  '<isindex action="javascript:alert(1)" type="image">',
  '<input type="image" src="x" onerror="alert(1)">',
  '<marquee onstart="alert(1)">x</marquee>',
  '<a href="&#0000106&#0000097&#0000118&#0000097&#0000115&#0000099&#0000114&#0000105&#0000112&#0000116&#0000058alert(1)">x</a>',
];

const ALLOWED_ATTRIBUTES = new Set([
  "href", "rel", "target", "title", "class", "id", "data-embed", "data-embed-id", "aria-label",
  "src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding", "colspan", "rowspan", "start",
]);
const SAFE_HREF = /^(\/(?!\/)|#|https?:\/\/|mailto:)/i;

describe("renderBody: XSS vectors", () => {
  it.each(XSS_VECTORS)("neutralises %s", (vector) => {
    const out = html(vector);
    expect(out).not.toMatch(/<(script|style|iframe|object|embed|svg|math|form|input|button|textarea|meta|base|link|template|noscript|video|marquee|isindex)\b/i);
    // Text may mention "javascript:" (a markdown link we refused stays text); attributes may not.
    expect(out).not.toMatch(/=\s*"\s*(javascript|vbscript|data):/i);
    for (const el of elements(out)) {
      for (const [name, value] of Object.entries(el.attribs)) {
        expect(ALLOWED_ATTRIBUTES.has(name), `${el.name}[${name}]`).toBe(true);
        if (name === "href") expect(value).toMatch(SAFE_HREF);
        if (name === "src") expect(value.startsWith(`${IMAGE_PROXY_ORIGIN}/`)).toBe(true);
        if (name === "id") expect(value.startsWith("hc-")).toBe(true);
      }
    }
  });

  it("survives absurd nesting and length", () => {
    expect(() => html("<div>".repeat(20_000) + "x")).not.toThrow();
    expect(() => html("> ".repeat(5_000) + "x")).not.toThrow();
    expect(html("a".repeat(200_000)).length).toBeLessThan(110_000);
  });
});

describe("short links in snaps", () => {
  const long = "https://www.example.com/articles/2026/12/a-very-long-story-title?ref=snap&x=1";

  it("shows a bare URL shortened in a snap, with the whole href and the full URL in the title", () => {
    const html = renderBody(`look ${long}`, { variant: "snap" });
    expect(html).toContain(">example.com/articles/2026/12/a-…</a>");
    expect(html).toContain(`href="${long.replaceAll("&", "&amp;")}"`);
    expect(html).toContain(`title="${long.replaceAll("&", "&amp;")}"`);
  });

  it("leaves a named link and a short URL as written", () => {
    expect(renderBody(`[my video](${long})`, { variant: "snap" })).toContain(">my video</a>");
    expect(renderBody("see https://peakd.com/x", { variant: "snap" })).toContain(">peakd.com/x</a>");
  });

  it("never shortens in posts and comments", () => {
    expect(renderBody(long, { variant: "post" })).toContain(`>${long.replaceAll("&", "&amp;")}</a>`);
    expect(renderBody(long, { variant: "comment" })).not.toContain("…");
  });
});

/**
 * Bodies written on PeakD and other front-ends (reader report, 2026-12-28): trimmed from real posts
 * (@gwajnberg/hive-tideway-contest-prizes-and-some-updates-my6qdfln5tvs and
 * @shiftrox/enpt-br-merry-christmas-community-christmas-2026). The whole body sits in a
 * `<div class="text-justify">`, so every paragraph is a child of that div, not of the body: the
 * block gap must reach them (globals.css), and the structure must come out as written.
 */
describe("renderBody: bodies wrapped in Hive layout blocks", () => {
  const GWAJNBERG = [
    "<center> ",
    `<img src="${IMAGE}" alt="Hive to Solana banner.png">`,
    "</center>",
    "<center><sub> Banner created in canva </sub> </center>",
    "<p></p>",
    "",
    '<div class = "text-justify">',
    "",
    "",
    "<p>&emsp;  Finally we need to distribute the prize and we got 5 users writing posts.</p>",
    "",
    "<p>&emsp;   I am writing this post from my phone. By the way I am using hivebr.app developed by @mengao . </p>",
    "",
    "<center>",
    `![](${IMAGE})`,
    "</center>",
    "",
    '<div class="text-center"><sub><a href="https://hivebr.app/@fumofumo/hive-tideaway-review">printscreen from @fumofumo post.</a></sub> </div>',
    "<p></p>",
    "",
    "",
    "<p>&emsp;   So let’s go for the prizes. You can check the post <a href=\"https://hivebr.app/@fumofumo/hive-tideaway-review\"> Here </a></p>",
    "",
    '<p>&emsp; I liked also @les90 <a href="https://hivebr.app/@les90/hive-tideway-a-way-to"> post </a>and @cwow2 <a href="https://hivebr.app/@cwow2/solusdc-expose-on-hive"> post <\\a>  bringing some hype for the project.</p>',
    "",
    "@cwow2 @bulliontools @panosdada",
    "",
    `<center>[![](${IMAGE})](https://vote.hive.uno/@gwajnberg)</center>`,
    "<center><sub> Banner created in canva </sub> </center>",
    "<p></p>",
    "",
    "</div>",
  ].join("\n");

  const SHIFTROX = [
    '<div class="text-justify">',
    "",
    `<center>![image.png](${IMAGE})[Unsplash](https://unsplash.com/pt-br/fotografias/x)</center>`,
    "",
    "",
    "I would like to express my Merry Christmas wishes to the Hive community. 2026 was an incredible year.",
    "",
    "A lot happened, and I hope even more will happen next year.",
    "",
    "Challenges will always exist!",
    "",
    "____",
    "",
    "<center><div>",
    "",
    "**Let's Connect:** [Hive Grove](https://www.playhivegrove.com/) | [X](https://x.com/shiftrox_)",
    "",
    "**My Reference Links:** [Publish0x](https://www.publish0x.com?a=zPdyXDAPbQ)",
    "",
    "",
    "</div></center>",
    "",
    "",
    "</div>",
  ].join("\n");

  const childrenOf = (el: Element) => el.children.filter(isTag);

  it("keeps each paragraph of a wrapped body its own <p>, in the wrapper (gwajnberg)", () => {
    const out = html(GWAJNBERG);
    const justify = elements(out).find((el) => el.attribs.class === "hc-justify");
    expect(justify).toBeDefined();
    const names = childrenOf(justify as Element).map((el) => el.name);
    expect(names).toEqual(["p", "p", "div", "div", "p", "p", "p", "div", "div"]);
    // Empty <p></p> spacers leave nothing behind.
    expect(out).not.toMatch(/<p>\s*<\/p>/);
  });

  it("closes a caption's <sub> inside its own block: the paragraphs after it are not small", () => {
    const out = html(GWAJNBERG);
    const subs = elements(out).filter((el) => el.name === "sub");
    expect(subs.map((sub) => textOfEl(sub).trim())).toEqual(["Banner created in canva", "printscreen from @fumofumo post.", "Banner created in canva"]);
    for (const sub of subs) expect(sub.parent && isTag(sub.parent) ? sub.parent.name : "").toBe("p");
  });

  it("reads an end tag typed with a backslash (<\\a>) as the end tag", () => {
    const out = html(GWAJNBERG);
    expect(out).not.toContain("&lt;\\a&gt;");
    const link = elements(out).find((el) => el.name === "a" && el.attribs.href === "/@cwow2/solusdc-expose-on-hive");
    expect(link && textOfEl(link)).toBe(" post ");
    expect(out).toContain("</a>  bringing some hype for the project.</p>");
  });

  it("keeps a backslash tag in code, and a backslash before anything else, as written", () => {
    expect(prepareSource("write `<\\a>` like so")).toBe("write `<\\a>` like so");
    expect(prepareSource("C:<\\path>")).toBe("C:<\\path>");
    expect(prepareSource("<b>x<\\b>")).toBe("<b>x</b>");
  });

  it("makes links to this site's own pages in-site links (the author wrote on hivebr.app)", () => {
    const out = html(GWAJNBERG);
    const own = elements(out).filter((el) => el.name === "a" && (el.attribs.href ?? "").includes("fumofumo/hive-tideaway-review"));
    expect(own.map((el) => el.attribs.href)).toEqual(["/@fumofumo/hive-tideaway-review", "/@fumofumo/hive-tideaway-review"]);
    expect(own.every((el) => el.attribs.target === undefined)).toBe(true);
  });

  it("renders a markdown image-link inside <center> as a linked picture", () => {
    const out = html(GWAJNBERG);
    const link = elements(out).find((el) => el.name === "a" && el.attribs.href === "https://vote.hive.uno/@gwajnberg");
    expect(link && childrenOf(link).map((el) => el.name)).toEqual(["img"]);
    expect(out).not.toContain("![");
  });

  it("keeps each paragraph of a wrapped PeakD body its own <p> (shiftrox)", () => {
    const out = html(SHIFTROX);
    const justify = elements(out).find((el) => el.attribs.class === "hc-justify") as Element;
    expect(childrenOf(justify).map((el) => el.name)).toEqual(["div", "p", "p", "p", "hr", "div"]);
    const footer = childrenOf(justify).at(-1) as Element;
    expect(footer.attribs.class).toBe("hc-center");
    const inner = childrenOf(footer)[0];
    expect(childrenOf(inner).map((el) => el.name)).toEqual(["p", "p"]);
    expect(out).not.toContain("**");
  });
});

function textOfEl(el: Element): string {
  return el.children.map((child) => (isTag(child) ? textOfEl(child) : "data" in child ? String(child.data) : "")).join("");
}

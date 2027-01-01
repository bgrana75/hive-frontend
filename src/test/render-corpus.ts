import { isTag, type ChildNode, type Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { expect } from "vitest";

import { IMAGE_PROXY_ORIGIN } from "@/domain/media/media";

/**
 * Bodies for the content renderer's tests, shared by its Node tests and its browser (jsdom) parity
 * and XSS tests (src/domain/content/content-renderer*.test.ts), so both sides check the same input.
 */

const IMAGE = "https://files.peakd.com/file/peakd-hive/alice/photo.jpg";

/**
 * XSS vectors (OWASP cheat sheet, mXSS classics, Hive-specific tricks). Each output is checked
 * structurally: only allowed elements, no event handlers or styles, every URL safe.
 */
export const XSS_VECTORS = [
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


/** Ordinary Hive bodies: markdown, raw HTML wrappers, mentions, tags, images, links, embeds, tables, code. */
export const ORDINARY_BODIES = [
  "# A title\n\nSome **bold** and _italic_ text, with a [link](https://example.com) and @alice and #photography.",
  `<center>\n\n![photo](${IMAGE})\n\n*A caption*\n\n</center>\n\nText after.`,
  "https://www.youtube.com/watch?v=dQw4w9WgXcQ\n\nA video above.",
  "| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nconst x = 1;\n```",
  "> A quote\n> with two lines\n\n1. one\n2. two\n\n- [ ] not a task list",
  "Line one\nline two (a single newline is a break on Hive)\n\nhttps://hive.blog/@alice/a-post links here.",
  '<div class="pull-right">right</div><div class="text-justify">justified</div>\n\n<sub>small</sub> <sup>up</sup>',
];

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

/** A rendered body holds only allowed elements and attributes, no handlers or styles, and only safe URLs. */
export function expectSafeRender(out: string): void {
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
}

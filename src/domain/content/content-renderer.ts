import render from "dom-serializer";
import { Element, isTag, isText, Text, type ChildNode } from "domhandler";
import { parseDocument } from "htmlparser2";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

import { isHiveFrontendUrl, localPathOfHiveUrl, routes } from "@/config/routes";
import { IMAGE_PROXY_ORIGIN, proxiedImageUrl, sizedImageUrl } from "@/domain/media/media";
import { shortUrlText } from "@/lib/short-url";

import { isImageUrl, scanMentionsAndTags } from "./content";
import { embedOf, EXTERNAL_REL, type Embed } from "./embed";

/**
 * THE content renderer (CLAUDE.md §4, §7): the one place a Hive body (markdown mixed with raw
 * HTML, written by anyone) becomes HTML we put on a page. Posts and comments use it; snaps will.
 * Isomorphic: on the server it runs inside the cached data access layer (a body is rendered once per
 * cache entry); in a reader's browser the client chain reads (src/client-chain) load it with
 * `import()` only when a page is read there (docs/HAFSQL_NOTES.md §20), so it is never in a page's
 * first bundle. Same code, same output on both sides (parity tests in Node and jsdom).
 *
 * Every body is hostile. The pipeline:
 * 1. `prepareSource`: NUL and HTML comments removed, length capped, `<center>` / `<div>` wrappers
 *    put on their own lines so the markdown inside them is parsed (CommonMark would keep it raw),
 *    end tags typed with a backslash (`<\a>`) read as end tags.
 * 2. markdown-it (raw HTML on, bare URLs linked, single newlines as line breaks: Hive's dialect).
 * 3. The HTML is parsed (htmlparser2) and REBUILT element by element from an allow-list
 *    (`convert`): unknown elements are unwrapped, dangerous ones dropped with their content, every
 *    attribute is re-created from what we allow (no `style`, no event handlers, no `data-*` from
 *    the author). Here the Hive conventions apply: @mentions and #tags become our links, links to
 *    other Hive front-ends become our pages (src/config/routes.ts), bare image links become
 *    images, every image goes through the Hive image proxy, YouTube and 3Speak links on a line of
 *    their own, and video files on allow-listed hosts (Skatehive's `<iframe>`, PeakD's `<video>`,
 *    Liketu's clip links; src/config/video.ts) become click-to-load facades
 *    (src/domain/content/embed.ts), legacy classes
 *    (`pull-left`, `text-center` …) map to our own.
 * 4. sanitize-html with a strict allow-list as the last word: whatever step 3 produced, only
 *    these tags, attributes, classes and URL schemes leave, and images only from the proxy.
 *
 * Styling is the `.hive-content` block in src/app/globals.css (tokens only).
 */

export type RenderVariant = "post" | "comment" | "snap";

/**
 * The output holds no words of the site's own: it is cached once for every reader whatever their
 * language (docs/I18N.md §3). A video facade's accessible name ("Play the YouTube video") is set in
 * the browser by RenderedBody, from the messages file.
 */
/** A body renderer as a mapper holds it: the body, and what only the item's row knows (its video's still). */
export type BodyRender = (body: string, extras?: Pick<RenderOptions, "leadStill" | "withoutLeadVideo">) => string;

export interface RenderOptions {
  variant: RenderVariant;
  /**
   * A still for the body's first video facade when the video brings none of its own (`leadStillOf`:
   * the item's stored thumbnail). Proxied, shown whole and never enlarged.
   */
  leadStill?: string | null;
  /**
   * Leave the body's first video facade out: on a watch page (`postLayoutOf`) the page shows the
   * video the body leads with above the title, so the body must not show it a second time.
   */
  withoutLeadVideo?: boolean;
}

/**
 * How the variants differ: heading levels (the page's own headings come first), image sizes, and
 * `shortLinks`: a link whose text is its own URL shows it shortened like X (`shortUrlText`; the
 * href stays whole, the full URL in the title). Snaps only: in posts and comments a URL written
 * out is part of the text the author wrote.
 */
const VARIANTS: Readonly<Record<RenderVariant, { headingOffset: number; imageWidth: number; sizes: string; shortLinks: boolean }>> = {
  // The page title is the h1, so a body's h1 is an h2.
  post: { headingOffset: 1, imageWidth: 724, sizes: "(max-width: 760px) 100vw, 724px", shortLinks: false },
  // Comments sit under the section's h2.
  comment: { headingOffset: 2, imageWidth: 640, sizes: "(max-width: 760px) 100vw, 640px", shortLinks: false },
  // A snap: a comment's levels and sizes (its headings are styled at body size).
  snap: { headingOffset: 2, imageWidth: 640, sizes: "(max-width: 760px) 100vw, 640px", shortLinks: true },
};

/** Characters rendered at most. Hive caps a body at 64 KiB, so this only stops abuse. */
export const MAX_SOURCE_LENGTH = 100_000;
/** Elements nested deeper than this are flattened to their text (a stack-depth guard). */
const MAX_NESTING = 40;
const MAX_URL_LENGTH = 2_000;
const MAX_ALT_LENGTH = 300;
const MAX_IMAGE_DIMENSION = 5_000;

export { EXTERNAL_REL } from "./embed";
/** Prefix of every id from content, so an author's id can never clobber one of the page's own. */
export const CONTENT_ID_PREFIX = "hc-";

/** Legacy classes Hive front-ends allow (condenser's whitelist) → ours, styled in globals.css. */
const LEGACY_CLASSES: Readonly<Record<string, string>> = {
  "pull-left": "hc-pull-left",
  "pull-right": "hc-pull-right",
  "text-justify": "hc-justify",
  "text-center": "hc-center",
  "text-right": "hc-right",
  "text-rtl": "hc-rtl",
};
const ALIGN_CLASSES: Readonly<Record<string, string>> = { center: "hc-center", right: "hc-right" };
const IMAGE_ALIGN_CLASSES: Readonly<Record<string, string>> = { left: "hc-pull-left", right: "hc-pull-right" };
/** Every class that may appear in rendered content. */
const CONTENT_CLASSES = [
  ...Object.values(LEGACY_CLASSES),
  "hc-table",
  "hc-embed",
  "hc-embed-thumb",
  "hc-embed-thumb-whole",
  "hc-embed-play",
  "hc-embed-label",
  "hc-embed-source",
];

/** Elements kept as they are (with the attributes `attributesOf` allows). */
const KEPT = new Set([
  "p", "br", "hr", "blockquote", "pre", "code", "kbd", "samp", "var", "em", "strong", "b", "i", "u", "s",
  "del", "ins", "mark", "sub", "sup", "small", "span", "div", "ul", "ol", "li", "dl", "dt", "dd",
  "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "details", "summary", "figure", "figcaption",
  "q", "cite", "abbr",
]);
/** Elements renamed to a kept one. */
const RENAMED: Readonly<Record<string, string>> = { strike: "s", center: "div", tt: "code", big: "span", font: "span" };
/** Elements dropped together with everything inside them. */
const DROPPED = new Set([
  "script", "style", "noscript", "template", "svg", "math", "object", "embed", "applet", "param",
  "textarea", "select", "option", "optgroup", "datalist", "input", "title", "head", "meta", "link",
  "base", "frame", "frameset", "noframes", "noembed", "xmp", "plaintext", "source", "track", "canvas",
  "dialog", "portal", "slot",
]);
/** Elements that may hold a video on its own line (an embed facade replaces the link). */
const LINE_CONTAINERS = new Set(["p", "div", "center", "li", "td", "blockquote"]);

const markdown = new MarkdownIt({ html: true, linkify: true, breaks: true, typographer: false });
// Only explicit http(s) URLs become links ("file.txt" or "a@b.c" stay text), as on Hive front-ends.
markdown.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

/** A `<center>` or `<div …>` opening or closing tag. */
const BLOCK_WRAPPER = /<\/?(?:center|div)(?:\s[^<>]*)?>/gi;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/**
 * A closing tag typed with a backslash (`<\a>`, `<\b>`). Browsers and HTML parsers read it as
 * text, so the element stays open: a link would run on to the end of its paragraph with `<\a>`
 * shown in it. The author meant `</a>`; nothing but an end tag can come of reading it so. Only the
 * elements we keep or rename (`<\path>` stays text).
 */
const BACKSLASH_END_TAG = new RegExp(
  `<\\\\(${["a", "h[1-6]", ...KEPT, ...Object.keys(RENAMED)].join("|")})\\s*>`,
  "gi",
);

/**
 * The source as markdown-it should see it. CommonMark keeps everything after `<center>` or
 * `<div>` raw HTML until a blank line, so `<center>\n![](x)\n</center>`, a common Hive pattern,
 * would show `![](x)` as text. Putting those wrapper tags on lines of their own, between blank
 * lines, lets the markdown inside them render. Fenced and indented code, and lines with inline
 * code, are left as written.
 */
export function prepareSource(body: string): string {
  const text = body
    .slice(0, MAX_SOURCE_LENGTH)
    .replaceAll("\u0000", "")
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  let fence: string | null = null;
  return text
    .split("\n")
    .map((line) => {
      const marker = FENCE.exec(line)?.[1];
      if (fence !== null) {
        if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
        return line;
      }
      if (marker) {
        fence = marker;
        return line;
      }
      if (/^(?: {4}|\t)/.test(line) || line.includes("`")) return line;
      return line.replace(BACKSLASH_END_TAG, "</$1>").replace(BLOCK_WRAPPER, (tag) => `\n\n${tag}\n\n`);
    })
    .join("\n");
}

type LinkTarget = { href: string; kind: "internal" | "external" | "mailto" };

const RELATIVE_BASE = "https://relative.invalid";
/** Relative links were written for a Hive front-end; those we cannot map resolve against hive.blog. */
const RELATIVE_FALLBACK = "https://hive.blog";

/** An in-page anchor: the author's id with our prefix, or null when nothing usable is left. */
function contentId(value: string): string | null {
  const cleaned = value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return cleaned === "" ? null : `${CONTENT_ID_PREFIX}${cleaned}`;
}

/**
 * Where a link in content goes, or null when it must not be a link (javascript:, data:, other
 * schemes, malformed). Hive front-end links and relative Hive paths become our own pages.
 */
export function linkTarget(raw: string): LinkTarget | null {
  const href = raw.trim();
  if (href === "" || href.length > MAX_URL_LENGTH) return null;
  if (href.startsWith("#")) {
    const local = localPathOfHiveUrl("", href);
    if (local) return { href: local, kind: "internal" };
    const id = contentId(href.slice(1));
    return id ? { href: `#${id}`, kind: "internal" } : null;
  }
  if (/^mailto:/i.test(href)) return /^mailto:[^\s<>"'`]+$/i.test(href) ? { href, kind: "mailto" } : null;
  let url: URL;
  try {
    url = new URL(href, RELATIVE_BASE);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.origin === RELATIVE_BASE) {
    const local = localPathOfHiveUrl(url.pathname, url.hash);
    if (local) return { href: local, kind: "internal" };
    return { href: new URL(`${url.pathname}${url.search}${url.hash}`, RELATIVE_FALLBACK).href, kind: "external" };
  }
  if (isHiveFrontendUrl(url)) {
    const local = localPathOfHiveUrl(url.pathname, url.hash);
    if (local) return { href: local, kind: "internal" };
  }
  return { href: url.href, kind: "external" };
}

function linkAttributes(target: LinkTarget): Record<string, string> {
  if (target.kind === "internal") return { href: target.href };
  if (target.kind === "mailto") return { href: target.href, rel: EXTERNAL_REL };
  return { href: target.href, rel: EXTERNAL_REL, target: "_blank" };
}

/** A positive pixel size from an attribute, or null. */
function dimension(value: string | undefined): string | null {
  if (!value || !/^\d{1,4}$/.test(value.trim())) return null;
  const n = Number(value);
  return n > 0 && n <= MAX_IMAGE_DIMENSION ? String(n) : null;
}

type Settings = (typeof VARIANTS)[RenderVariant] & {
  /** Providers whose facade this body has shown so far (document order). */
  shown: Set<Embed["provider"]>;
  /** `RenderOptions.leadStill`, until the first facade takes it. */
  leadStill: string | null;
  /** `RenderOptions.withoutLeadVideo`, until the first facade is left out. */
  withoutLeadVideo: boolean;
};

/**
 * An `<img>` through the Hive image proxy (src and a 1x/2x srcset), lazy, with the author's width
 * and height when given so the browser reserves the space. Null when the source is unusable.
 */
function imageElement(source: string, attribs: Record<string, string | undefined>, settings: Settings): Element | null {
  const src = source.trim().replace(/^\/\//, "https://");
  const proxied = proxiedImageUrl(src);
  if (proxied === null) return null;
  const width = settings.imageWidth;
  const out: Record<string, string> = {
    src: sizedImageUrl(proxied, width),
    srcset: `${sizedImageUrl(proxied, width)} ${width}w, ${sizedImageUrl(proxied, width * 2)} ${width * 2}w`,
    sizes: settings.sizes,
    alt: (attribs.alt ?? "").slice(0, MAX_ALT_LENGTH),
    loading: "lazy",
    decoding: "async",
  };
  if (attribs.title) out.title = attribs.title.slice(0, MAX_ALT_LENGTH);
  const w = dimension(attribs.width);
  const h = dimension(attribs.height);
  if (w) out.width = w;
  if (w && h) out.height = h;
  const align = IMAGE_ALIGN_CLASSES[(attribs.align ?? "").toLowerCase()];
  const classes = [align, ...legacyClasses(attribs.class)].filter(Boolean);
  if (classes.length > 0) out.class = [...new Set(classes)].join(" ");
  return new Element("img", out);
}

/**
 * The click-to-load facade of a video: a link to it, with a proxied still and a play mark. An
 * iframe video (YouTube, 3Speak) also gets a small link to its own site under it, which stays when
 * the player replaces the facade. That link holds only the provider's name: the cached HTML has no
 * words of the site's own, and `RenderedBody` words it in the reader's language ("Open on 3Speak").
 */
function embedFacade(embed: Embed, settings: Settings): ChildNode[] {
  settings.shown.add(embed.provider);
  if (settings.withoutLeadVideo && settings.shown.size === 1) {
    // The page shows this video above the body (a watch page). Its 3Speak "Watch on" line still goes.
    settings.withoutLeadVideo = false;
    settings.leadStill = null;
    return [];
  }
  const facade = facadeLink(embed, settings);
  if (embed.provider === "video") return [facade];
  const source = new Element("a", { href: embed.url, class: "hc-embed-source", rel: EXTERNAL_REL, target: "_blank" }, [
    new Text(embed.name),
  ]);
  return [facade, source];
}

function facadeLink(embed: Embed, settings: Settings): Element {
  const children: ChildNode[] = [];
  // The lead still belongs to the first facade only (the video the body leads with).
  const lead = embed.thumbnail === null ? settings.leadStill : null;
  settings.leadStill = null;
  const source = embed.thumbnail ?? lead;
  const still = source === null ? null : proxiedImageUrl(source);
  if (still) {
    children.push(
      new Element("img", {
        src: sizedImageUrl(still, settings.imageWidth),
        alt: "",
        loading: "lazy",
        decoding: "async",
        class: lead === null ? "hc-embed-thumb" : "hc-embed-thumb hc-embed-thumb-whole",
      }),
    );
  }
  const name = embed.name;
  children.push(new Element("span", { class: "hc-embed-play" }), new Element("span", { class: "hc-embed-label" }, [new Text(name)]));
  return new Element(
    "a",
    {
      href: embed.url,
      class: "hc-embed",
      "data-embed": embed.provider,
      "data-embed-id": embed.id,
      rel: EXTERNAL_REL,
      target: "_blank",
    },
    children,
  );
}

function legacyClasses(value: string | undefined): string[] {
  return (value ?? "")
    .split(/\s+/)
    .map((name) => LEGACY_CLASSES[name.toLowerCase()])
    .filter((name): name is string => name !== undefined);
}

/** The attributes a kept element may carry, rebuilt from the author's: class, id and a few per tag. */
function attributesOf(name: string, attribs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const classes = legacyClasses(attribs.class);
  const align = ALIGN_CLASSES[(attribs.align ?? "").toLowerCase()];
  if (align) classes.push(align);
  if (name === "center") classes.push("hc-center");
  if (classes.length > 0) out.class = [...new Set(classes)].join(" ");
  const id = attribs.id ?? (name === "a" ? attribs.name : undefined);
  const prefixed = id === undefined ? null : contentId(id);
  if (prefixed) out.id = prefixed;
  if ((name === "th" || name === "td") && attribs.colspan && /^\d{1,2}$/.test(attribs.colspan)) out.colspan = attribs.colspan;
  if ((name === "th" || name === "td") && attribs.rowspan && /^\d{1,3}$/.test(attribs.rowspan)) out.rowspan = attribs.rowspan;
  if (name === "ol" && attribs.start && /^-?\d{1,6}$/.test(attribs.start)) out.start = attribs.start;
  if (name === "abbr" && attribs.title) out.title = attribs.title.slice(0, MAX_ALT_LENGTH);
  return out;
}

/** The text inside a node. Iterative: content can nest thousands of elements deep. */
function textOf(node: ChildNode): string {
  let text = "";
  const stack: ChildNode[] = [node];
  while (stack.length > 0) {
    const current = stack.pop() as ChildNode;
    if (isText(current)) text += current.data;
    else if (isTag(current)) for (let i = current.children.length - 1; i >= 0; i -= 1) stack.push(current.children[i]);
  }
  return text;
}

const isBlank = (node: ChildNode) => isText(node) && node.data.trim() === "";
const isBreak = (node: ChildNode | undefined) => node === undefined || (isTag(node) && node.name === "br");

/** Whether `nodes[index]` is alone on its line: only blank text between it and a <br> or the edge. */
function aloneOnLine(nodes: readonly ChildNode[], index: number): boolean {
  let before = index - 1;
  while (before >= 0 && isBlank(nodes[before])) before -= 1;
  let after = index + 1;
  while (after < nodes.length && isBlank(nodes[after])) after += 1;
  return isBreak(nodes[before]) && isBreak(nodes[after]);
}

/** @mentions and #tags in text → links to our profile and topic pages (`scanMentionsAndTags`, the one rule). */
export function linkifyText(text: string): ChildNode[] {
  const out: ChildNode[] = [];
  let last = 0;
  for (const { kind, value, start, length } of scanMentionsAndTags(text)) {
    const written = text.slice(start, start + length);
    const href = kind === "mention" ? routes.user(value) : routes.topic(value.toLowerCase());
    if (start > last) out.push(new Text(text.slice(last, start)));
    out.push(new Element("a", { href }, [new Text(written)]));
    last = start + length;
  }
  if (last < text.length) out.push(new Text(text.slice(last)));
  return out.length === 0 ? [new Text(text)] : out;
}

interface Context {
  inLink: boolean;
  inCode: boolean;
  depth: number;
}

function convertChildren(parent: Element | null, given: readonly ChildNode[], ctx: Context, settings: Settings): ChildNode[] {
  const lines = parent === null || LINE_CONTAINERS.has(parent.name);
  const nodes = lines && !ctx.inLink ? withoutThreeSpeakWatchLine(given, settings) : given;
  const out = nodes.flatMap((node, index) => {
    if (lines && !ctx.inLink && isTag(node) && node.name === "a" && aloneOnLine(nodes, index)) {
      const href = (node.attribs.href ?? "").trim();
      const embed = embedOf(href);
      // A bare link to a video, or a link of any wording to a video file ("[Watch clip](….mp4)").
      if (embed && (textOf(node).trim() === href || embed.provider === "video")) return embedFacade(embed, settings);
    }
    return convert(node, ctx, settings);
  });
  return parent === null ? withoutTrailingRule(out, settings) : out;
}

/**
 * 3Speak's app writes "---" above its "▶ Watch on 3speak.tv" line; once that line is dropped
 * (`withoutThreeSpeakWatchLine`) the rule would end the body as a stray line, so it goes too.
 */
function withoutTrailingRule(nodes: ChildNode[], settings: Settings): ChildNode[] {
  if (!settings.shown.has("3speak")) return nodes;
  let end = nodes.length;
  while (end > 0 && isBlank(nodes[end - 1])) end -= 1;
  const last = nodes[end - 1];
  return last && isTag(last) && last.name === "hr" ? nodes.slice(0, end - 1) : nodes;
}

/** The line 3Speak's app appends under its video ("▶ [Watch on 3speak.tv](https://3speak.tv/@…)"). */
const THREESPEAK_WATCH_LINE = /^▶?\s*watch on 3speak(?:\.tv)?$/i;
const THREESPEAK_SITE = /^https:\/\/(?:www\.)?3speak\.tv\//i;

/**
 * Drops 3Speak's "▶ Watch on 3speak.tv" line once the body has shown a 3Speak player: the player
 * and its "Open on 3Speak" link already say it. A line is the nodes between two <br> (or the edges).
 */
function withoutThreeSpeakWatchLine(nodes: readonly ChildNode[], settings: Settings): readonly ChildNode[] {
  if (!settings.shown.has("3speak")) return nodes;
  const out: ChildNode[] = [];
  let line: ChildNode[] = [];
  const flush = (separator: ChildNode | null) => {
    const links = line.filter((node): node is Element => isTag(node) && node.name === "a");
    const others = line.filter((node) => isTag(node) && node.name !== "a");
    const duplicate =
      links.length === 1 && others.length === 0 && THREESPEAK_SITE.test(links[0].attribs.href ?? "") && THREESPEAK_WATCH_LINE.test(line.map(textOf).join("").trim());
    if (duplicate) {
      // The line goes with one of its breaks: the one before it, else the one after it.
      const last = out.at(-1);
      if (last && isTag(last) && last.name === "br") out.pop();
      else separator = null;
    } else out.push(...line);
    if (separator) out.push(separator);
    line = [];
  };
  for (const node of nodes) {
    if (isTag(node) && node.name === "br") flush(node);
    else line.push(node);
  }
  flush(null);
  return out;
}

function convert(node: ChildNode, ctx: Context, settings: Settings): ChildNode[] {
  if (isText(node)) return ctx.inLink || ctx.inCode ? [new Text(node.data)] : linkifyText(node.data);
  if (!isTag(node)) return [];
  const name = node.name.toLowerCase();
  if (DROPPED.has(name)) return [];
  if (ctx.depth >= MAX_NESTING) return [new Text(textOf(node))];
  const inner: Context = { ...ctx, depth: ctx.depth + 1 };
  const children = () => convertChildren(node, node.children, inner, settings);

  if (/^h[1-6]$/.test(name)) {
    const level = Math.min(6, Number(name[1]) + settings.headingOffset);
    return [new Element(`h${level}`, attributesOf(name, node.attribs), children())];
  }
  if (name === "a") return convertLink(node, inner, settings);
  if (name === "img") {
    const image = imageElement(node.attribs.src ?? "", node.attribs, settings);
    return image ? [image] : [];
  }
  if (name === "iframe" || name === "video" || name === "audio") return convertMedia(node, settings);
  if (name === "table") {
    return [new Element("div", { class: "hc-table" }, [new Element("table", attributesOf(name, node.attribs), children())])];
  }
  if (name === "pre" || name === "code") {
    return [new Element(name, attributesOf(name, node.attribs), convertChildren(node, node.children, { ...inner, inCode: true }, settings))];
  }
  const kept = KEPT.has(name) ? name : RENAMED[name];
  if (kept === "p") {
    // A paragraph left empty (its only image was unusable) would be a gap.
    const content = children();
    return content.every(isBlank) ? [] : [new Element("p", attributesOf(name, node.attribs), content)];
  }
  if (kept) return [new Element(kept, attributesOf(name, node.attribs), children())];
  // Anything else (forms, buttons, custom elements …): its content, without the element.
  return children();
}

function convertLink(node: Element, ctx: Context, settings: Settings): ChildNode[] {
  const href = (node.attribs.href ?? "").trim();
  const isBare = textOf(node).trim() === href;
  if (isBare && isImageUrl(href)) {
    const image = imageElement(href, {}, settings);
    if (image) return [image];
  }
  const children = convertChildren(node, node.children, { ...ctx, inLink: true }, settings);
  if (ctx.inLink) return children;
  const own = attributesOf("a", node.attribs);
  const target = linkTarget(href);
  // Not a link we allow: keep the text, and the element only when it is an anchor target (an id).
  if (target === null) return own.id ? [new Element("a", { id: own.id }, children)] : children;
  const attribs = { ...own, ...linkAttributes(target) };
  if (node.attribs.title) attribs.title = node.attribs.title.slice(0, MAX_ALT_LENGTH);
  if (settings.shortLinks && isBare && target.kind === "external") {
    const shown = shortUrlText(href);
    if (shown !== href) return [new Element("a", { ...attribs, title: target.href }, [new Text(shown)])];
  }
  return [new Element("a", attribs, children)];
}

/** An iframe, video or audio: a facade when it is a video we embed, else a plain link to its source. */
function convertMedia(node: Element, settings: Settings): ChildNode[] {
  const source =
    node.attribs.src ??
    node.children.find((child): child is Element => isTag(child) && child.name === "source")?.attribs.src ??
    "";
  const embed = embedOf(source.trim().replace(/^\/\//, "https://"), { embedded: true });
  if (embed) return embedFacade(embed, settings);
  const target = linkTarget(source);
  if (target === null || target.kind !== "external") return [];
  return [new Element("a", linkAttributes(target), [new Text(target.href)])];
}

const PROXY_PREFIX = `${IMAGE_PROXY_ORIGIN}/`;
const isProxiedSrcset = (value: string) =>
  value.split(",").every((entry) => entry.trim().startsWith(PROXY_PREFIX));

/** The last word: only this leaves the renderer, whatever the steps before produced. */
const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [...KEPT, "h2", "h3", "h4", "h5", "h6", "a", "img", "table"],
  allowedAttributes: {
    a: ["href", "title", "target", "rel", "class", "id", "data-embed", "data-embed-id", "aria-label"],
    img: ["src", "srcset", "sizes", "alt", "title", "width", "height", "loading", "decoding", "class"],
    th: ["colspan", "rowspan", "class", "id"],
    td: ["colspan", "rowspan", "class", "id"],
    ol: ["start", "class", "id"],
    abbr: ["title", "class", "id"],
    "*": ["class", "id"],
  },
  allowedClasses: { "*": CONTENT_CLASSES },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["https"] },
  allowedSchemesAppliedToAttributes: ["href", "src"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  // No `style` attribute is ever allowed, so sanitize-html never needs postcss to parse one (the
  // browser build replaces postcss with a stub: next.config.ts).
  parseStyleAttributes: false,
  nonTextTags: [...DROPPED, "iframe", "video", "audio"],
  exclusiveFilter: (frame) => frame.tag === "img" && !(frame.attribs.src ?? "").startsWith(PROXY_PREFIX),
  transformTags: {
    img: (tagName, attribs) => {
      const { srcset, ...rest } = attribs;
      return { tagName, attribs: srcset && isProxiedSrcset(srcset) ? { ...rest, srcset } : rest };
    },
  },
};

/**
 * A Hive body as safe HTML for `variant`. The result is meant for `dangerouslySetInnerHTML` inside
 * the `.hive-content` wrapper (RenderedBody); nothing else may be done to it.
 */
export function renderBody(body: string, { variant, leadStill = null, withoutLeadVideo = false }: RenderOptions): string {
  const settings: Settings = { ...VARIANTS[variant], shown: new Set(), leadStill, withoutLeadVideo };
  const html = markdown.render(prepareSource(body));
  const document = parseDocument(html);
  const rebuilt = convertChildren(null, document.children, { inLink: false, inCode: false, depth: 0 }, settings);
  return sanitizeHtml(render(rebuilt, { encodeEntities: "utf8" }), SANITIZE).trim();
}

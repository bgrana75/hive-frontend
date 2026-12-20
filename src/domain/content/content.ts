import { parseAsset } from "@/domain/asset/asset";

/**
 * Shared behaviour of Hive "comments": root posts, snaps and (later) replies are all Hive comments
 * (CLAUDE.md §4). Their mappers call these pure functions instead of keeping copies. No I/O; runs
 * on the server and in the browser.
 */

/**
 * Accounts whose posts are microblog containers: a top-level reply to one of them is a snap.
 * An observation, not a chain rule (docs/HAFSQL_NOTES.md §6); this is the only list of them.
 */
export const SNAP_CONTAINERS: readonly string[] = [
  "peak.snaps",
  "ecency.waves",
  "leothreads",
  "sportsbites",
];

/**
 * Accounts that reply automatically (badges, tips, curation notices, game recaps). They do not
 * count as human repliers. Observed in replies on 2026-12-19; extend here when another shows up.
 */
export const REPLY_BOT_ACCOUNTS: readonly string[] = [
  "actifit",
  "discovery-it",
  "hivebits",
  "hivebuzz",
  "hscr-isrc",
  "kylekatarn",
  "mshbd-bot",
  "pizzabot",
  "splinterboost",
  "tippybot",
  "worldmappin",
];

/** Tag aliases merged when normalising (RECOMMENDER.md §4): alias → canonical tag. */
export const TAG_ALIASES: Readonly<Record<string, string>> = {};

/** Tags kept per item, in the author's order. Hive front-ends allow up to 10. */
export const MAX_TAGS = 10;
/** Hive's tag length limit. Longer values are not real tags. */
const MAX_TAG_LENGTH = 24;
/** Image URLs kept per item (the card needs one; a gallery a few). */
export const MAX_IMAGES = 10;
const MAX_URL_LENGTH = 1_000;
const MAX_APP_LENGTH = 100;

export type ContentKind = "POST" | "SNAP";

const COMMUNITY_NAME = /^hive-\d+$/;

/** The kind of a Hive comment from its parent author, or null for an ordinary reply. */
export function contentKindOf(parentAuthor: string): ContentKind | null {
  if (parentAuthor === "") return "POST";
  return SNAP_CONTAINERS.includes(parentAuthor) ? "SNAP" : null;
}

/** The identity of a Hive comment as one string, for maps and sets: `author/permlink`. */
export const contentKey = (author: string, permlink: string) => `${author}/${permlink}`;

/** The community name when a category is one (`hive-NNNNNN`), else null. */
export function communityOf(category: string): string | null {
  return COMMUNITY_NAME.test(category) ? category : null;
}

/**
 * Topic tags: lower case, without `#`, spaces as hyphens, only letters, digits and hyphens,
 * deduplicated, aliases merged, community names dropped (the community is its own field), at most
 * MAX_TAGS. Anything that is not an array of strings gives no tags.
 */
export function normaliseTags(
  raw: unknown,
  aliases: Readonly<Record<string, string>> = TAG_ALIASES,
): string[] {
  if (!Array.isArray(raw)) return [];
  const tags: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const cleaned = value
      .trim()
      .toLowerCase()
      .replace(/^#+/, "")
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}-]/gu, "");
    if (cleaned === "" || cleaned.length > MAX_TAG_LENGTH || COMMUNITY_NAME.test(cleaned)) continue;
    const tag = aliases[cleaned] ?? cleaned;
    if (!tags.includes(tag)) tags.push(tag);
    if (tags.length === MAX_TAGS) break;
  }
  return tags;
}

export interface AppInfo {
  /** As written, trimmed ("peakd/2026.12.6"). */
  app: string | null;
  /** Lower-case name before the slash ("peakd"). */
  appName: string | null;
}

/** The publishing app from json_metadata. Untrusted: anyone can write any value. */
export function appOf(metadata: unknown): AppInfo {
  const raw = isRecord(metadata) ? metadata.app : undefined;
  if (typeof raw !== "string") return { app: null, appName: null };
  const app = raw.trim().slice(0, MAX_APP_LENGTH);
  if (app === "") return { app: null, appName: null };
  const appName = app.split("/")[0].trim().toLowerCase();
  return { app, appName: appName === "" ? null : appName };
}

const MARKDOWN_IMAGE = /!\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>]+)>?(?:\s+["'][^)]*["'])?\s*\)/gi;
const HTML_IMAGE = /<img\b[^>]*?\bsrc\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi;
const BARE_IMAGE_URL = /(?<![("'=])\bhttps?:\/\/\S+?\.(?:png|jpe?g|gif|webp|avif)(?:\?\S*)?(?=\s|$)/gi;

/** Distinct image URLs in a body, in order of appearance: markdown, `<img>` and bare image links. */
export function bodyImages(body: string): string[] {
  const found: { index: number; url: string }[] = [];
  for (const pattern of [MARKDOWN_IMAGE, HTML_IMAGE]) {
    for (const match of body.matchAll(pattern)) found.push({ index: match.index, url: match[1] });
  }
  for (const match of body.matchAll(BARE_IMAGE_URL)) found.push({ index: match.index, url: match[0] });
  found.sort((a, b) => a.index - b.index);
  return [...new Set(found.map(({ url }) => url))];
}

const isImageUrl = (value: unknown): value is string =>
  typeof value === "string" && /^https?:\/\//i.test(value) && value.length <= MAX_URL_LENGTH;

/**
 * Images for display: json_metadata `image` (most apps) or `images` (InLeo) when present, else the
 * body's images. At most MAX_IMAGES, deduplicated.
 */
export function contentImages(metadata: unknown, body: string): string[] {
  const fromMetadata = isRecord(metadata)
    ? [metadata.image, metadata.images].flatMap((list) => (Array.isArray(list) ? list : []))
    : [];
  const listed = fromMetadata.filter(isImageUrl);
  const images = listed.length > 0 ? listed : bodyImages(body).filter(isImageUrl);
  return [...new Set(images)].slice(0, MAX_IMAGES);
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/**
 * Words of readable text, the reading-time input (RECOMMENDER.md §3): the words of `toPlainText`,
 * so markup, images, code blocks and URLs are not words. Scripts without spaces (Chinese,
 * Japanese) count one word per run, so they undercount.
 */
export function wordCount(body: string): number {
  return toPlainText(body).match(WORD)?.length ?? 0;
}

/** Characters kept in a stored excerpt: enough for three lines on a phone, two on a desktop card. */
export const EXCERPT_MAX_LENGTH = 280;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
  deg: "°",
  euro: "€",
};

/** Decodes HTML character references. Unknown names and invalid code points stay as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, ref: string) => {
    if (ref[0] !== "#") return NAMED_ENTITIES[ref.toLowerCase()] ?? match;
    const code = ref[1] === "x" || ref[1] === "X" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    const valid = Number.isInteger(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
    return valid ? String.fromCodePoint(code) : match;
  });
}

/** Line-level markdown markers: headings, block quotes, list bullets and numbers. */
const LINE_MARKER = /^[ \t]*(?:#{1,6}(?=[ \t]|$)|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t]))[ \t]*/gm;
/** Horizontal rules and table separator rows (`---`, `***`, `| :--- | ---: |`). */
const RULE_LINE = /^[ \t]*(?:(?:[-*_][ \t]*){3,}|\|?(?:[ \t]*:?-{2,}:?[ \t]*\|)+[ \t]*:?-{0,}:?[ \t]*)$/gm;
/** A run of hashtags at the very end of a text ("… #travel #photo"). */
const TRAILING_HASHTAGS = /(?:^|\s)(?:#[\p{L}\p{N}_-]+\s*)+$/u;

/**
 * The readable text of a Hive body (markdown with HTML mixed in), on one line: no images, code
 * blocks, URLs, tags or markdown markers; link text kept, entities decoded, whitespace collapsed.
 * The one place markup becomes plain text: excerpts and word counts both use it. The result is
 * text, not HTML: render it as a React text node, never as markup.
 */
export function toPlainText(body: string): string {
  let text = body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ")
    // Fenced code blocks: a run of code says nothing in an excerpt.
    .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[ \t]*$|(?![\s\S]))/gm, " ")
    .replace(/<pre\b[\s\S]*?<\/pre\s*>/gi, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    // Links keep their text; footnote markers ("[[1]](#ref-1)") and reference definitions go.
    .replace(/\[\[\d+\]\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*\[[^\]]+\]:[ \t]*\S+.*$/gm, " ")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/`+([^`]*)`+/g, "$1")
    // Escaped characters are text: park them so the marker rules below leave them alone.
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, (_, char: string) => `\uE000${char.codePointAt(0)}\uE001`)
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(RULE_LINE, " ");
  // Markers can nest ("> - item"); strip until none is left.
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text.replace(LINE_MARKER, "");
  }
  text = text
    .replace(/\|/g, " ")
    // Emphasis: * and ~~ anywhere; _ only at word edges, so snake_case survives.
    .replace(/\*+|~~/g, "")
    .replace(/(^|[\s(])_+|_+(?=[\s).,!?;:]|$)/g, "$1")
    .replace(/\uE000(\d+)\uE001/g, (_, code: string) => String.fromCodePoint(Number(code)));
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

/**
 * A short plain-text preview of a body: `toPlainText` without a trailing run of hashtags, cut at
 * a word boundary near `maxLength` characters (code points, so emoji are never split) with "…".
 * A single very long word is cut hard. Display clamps it further to two or three lines.
 */
export function excerptOf(body: string, maxLength: number = EXCERPT_MAX_LENGTH): string {
  const text = toPlainText(body).replace(TRAILING_HASHTAGS, "").trim();
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  let cut = chars.slice(0, maxLength).join("");
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > maxLength * 0.6) cut = cut.slice(0, lastSpace);
  return `${cut.replace(/[\s.,;:!?…–—-]+$/u, "")}…`;
}

/**
 * A fingerprint of a body's template: lower case, URLs, mentions and numbers blanked, whitespace
 * collapsed, then FNV-1a 64-bit as hex. Step reports and templated game posts from one app share
 * it, which is an input to app-generated detection (RECOMMENDER.md §6).
 */
export function bodyFingerprint(body: string): string {
  const skeleton = body
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "u")
    .replace(/@[a-z0-9.-]+/g, "@")
    .replace(/\d+([.,]\d+)*/g, "0")
    .replace(/\s+/g, " ")
    .trim();
  return fnv1a64(skeleton);
}

const FNV_OFFSET = BigInt("0xcbf29ce484222325");
const FNV_PRIME = BigInt("0x100000001b3");
const MASK_64 = BigInt("0xffffffffffffffff");

function fnv1a64(text: string): string {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash.toString(16).padStart(16, "0");
}

/**
 * An HBD amount as HafSQL stores it (numeric text, e.g. "1.316") in milli-HBD. Parsed by the one
 * asset parser, so a value with more than three decimals throws instead of being rounded.
 */
export function toMilliHbd(value: string | null): bigint {
  if (value === null) return BigInt(0);
  return BigInt(parseAsset(`${value} HBD`).units);
}

/** Hive pays a post or comment out once, this long after it was created. */
export const PAYOUT_WINDOW_DAYS = 7;

/** Whether the payout window of content created at `createdAt` has closed at `asOf`. */
export function isPaidOut(createdAt: Date, asOf: Date): boolean {
  return asOf.getTime() - createdAt.getTime() >= PAYOUT_WINDOW_DAYS * 86_400_000;
}

const payoutFormatters = new Map<string, Intl.NumberFormat>();

/**
 * The one payout display: milli-HBD as dollars ("$14.99"), as Hive front-ends show it. Two
 * decimals; amounts under one cent keep three ("$0.003") so a small payout does not read as zero.
 */
export function formatPayout(milliHbd: bigint, locale: string): string {
  const tiny = milliHbd > BigInt(0) && milliHbd < BigInt(10);
  const key = `${locale}:${tiny ? 3 : 2}`;
  let formatter = payoutFormatters.get(key);
  if (!formatter) {
    const digits = tiny ? 3 : 2;
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    payoutFormatters.set(key, formatter);
  }
  return formatter.format(Number(milliHbd) / 1000);
}

/** What the vote badge shows: the pending payout, or the final amount once paid out. */
export interface PayoutDisplay {
  amount: string;
  paidOut: boolean;
}

export function payoutDisplay(
  content: { createdAt: Date; pendingPayoutHbd: bigint; payoutHbd: bigint },
  asOf: Date,
  locale: string,
): PayoutDisplay {
  const paidOut = isPaidOut(content.createdAt, asOf);
  return { amount: formatPayout(paidOut ? content.payoutHbd : content.pendingPayoutHbd, locale), paidOut };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

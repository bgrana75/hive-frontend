import { z } from "zod";

import { SNAP_CONTAINER_CONFIG } from "@/config/snaps";
import { parseAsset } from "@/domain/asset/asset";
import { fromBase64Url, toBase64Url } from "@/lib/base64url";

import { embedOf, isVideoLink, type Embed } from "./embed";
import { isAccountName, isCommunityName, isPermlink } from "./hive-identifiers";

/**
 * Shared behaviour of Hive "comments": root posts, snaps and (later) replies are all Hive comments
 * (CLAUDE.md §4). Their mappers call these pure functions instead of keeping copies. No I/O; runs
 * on the server and in the browser.
 */

/**
 * Accounts whose posts are microblog containers: a top-level reply to one of them is a snap.
 * The list is SNAP_CONTAINER_CONFIG (src/config/snaps.ts); this is its accounts.
 */
export const SNAP_CONTAINERS: readonly string[] = SNAP_CONTAINER_CONFIG.map(({ account }) => account);

/**
 * Accounts whose mute lists Hive front-ends treat as shared blacklists: `hive.blog` (the condenser
 * team's list, followed by 761 accounts) and `plentyofphish` (phishing accounts, followed by 630).
 * Together about 1,100 accounts on 2026-12-20 (docs/HAFSQL_NOTES.md §11). A post by an account on
 * one of these lists carries MODERATION.muteList. The only list of them; empty it to stop using
 * shared lists.
 */
export const SHARED_MUTE_LISTS: readonly string[] = ["hive.blog", "plentyofphish"];

/**
 * Why a Hive front-end would hide or grey an item: a bitmask stored as `content.moderation`.
 * Bits 1–16 are hivemind's own muted reasons, with the same numbering the bridge API reports in
 * `stats.muted_reasons` (reason id n = bit 1 << n; checked against hivemind's SQL on 2026-12-20).
 * Bits 32 and 64 are ours. See docs/HAFSQL_NOTES.md §11.
 */
export const MODERATION = {
  /** 0: muted by a community moderator (`mutePost`). */
  communityMute: 1,
  /** 1: posted in a restricted (journal / council) community by a non-member. */
  communityType: 2,
  /** 2: replies under a muted parent. Never set on a root post. */
  mutedParent: 4,
  /** 3: the author's reputation is at or below hivemind's grey line (display reputation ≈ 1). */
  lowReputation: 8,
  /** 4: the author has the "muted" role (-2) in the item's community. */
  mutedRole: 16,
  /** hivemind's `is_hidden` (bridge `stats.hide`). */
  hidden: 32,
  /** The author is on one of the SHARED_MUTE_LISTS. */
  muteList: 64,
} as const;

/** Every reason a logged-out, public feed leaves an item out for: all of them. */
export const PUBLIC_FEED_MODERATION_MASK = Object.values(MODERATION).reduce((mask, bit) => mask | bit, 0);

/** Why a page collapses a post or comment behind a notice: a MODERATION reason, or NSFW. */
export type HiddenReason = keyof typeof MODERATION | "nsfw";

/** How a post or comment page shows an item: normally, or collapsed behind a notice the reader can open. */
export interface ContentVisibility {
  hidden: boolean;
  /** Why, in MODERATION bit order then NSFW. Empty when not hidden. */
  reasons: HiddenReason[];
}

/**
 * The ONE display rule for posts and comments on their own page. Hive front-ends do not show a
 * muted, grey or hidden item as normal, and neither do we: the page exists, but the body is
 * collapsed behind a notice that says why, and the reader can open it. NSFW is treated the same
 * way. `moderation` is the MODERATION mask (null = not checked yet: shown); `nsfw` is the post's
 * nsfw tag or its community's NSFW flag.
 */
export function visibilityOf(moderation: number | null, nsfw: boolean): ContentVisibility {
  const reasons: HiddenReason[] = (Object.keys(MODERATION) as (keyof typeof MODERATION)[]).filter(
    (reason) => ((moderation ?? 0) & MODERATION[reason]) !== 0,
  );
  if (nsfw) reasons.push("nsfw");
  return { hidden: reasons.length > 0, reasons };
}

/** What the ingest reads about an item's moderation; null fields were not found in hivemind. */
export interface ModerationFacts {
  /** hive_posts.is_muted */
  isMuted: boolean | null;
  /** hive_posts.muted_reasons: hivemind stores bits 0–2 only. */
  mutedReasons: number | null;
  /** hive_posts.is_hidden */
  isHidden: boolean | null;
  /** hive_accounts_view.is_grayed for the author. */
  authorGrayed: boolean | null;
  /** hive_roles.role_id of the author in the item's community. */
  authorRole: number | null;
  /** The author is muted by a SHARED_MUTE_LISTS account. */
  authorOnMuteList: boolean;
}

/** hivemind's role id for a muted community member. */
const MUTED_ROLE_ID = -2;
const HIVEMIND_STORED_REASONS = MODERATION.communityMute | MODERATION.communityType | MODERATION.mutedParent;

/**
 * The MODERATION mask for an item, as the bridge API would describe it plus our two bits. A muted
 * post without a stored reason (older hivemind rows) counts as a moderator mute.
 */
export function moderationOf(facts: ModerationFacts): number {
  let mask = (facts.mutedReasons ?? 0) & HIVEMIND_STORED_REASONS;
  if (facts.isMuted && mask === 0) mask |= MODERATION.communityMute;
  if (facts.authorGrayed) mask |= MODERATION.lowReputation;
  if (facts.authorRole === MUTED_ROLE_ID) mask |= MODERATION.mutedRole;
  if (facts.isHidden) mask |= MODERATION.hidden;
  if (facts.authorOnMuteList) mask |= MODERATION.muteList;
  return mask;
}

/** Tag aliases merged when normalising (RECOMMENDER.md §4): alias → canonical tag. */
export const TAG_ALIASES: Readonly<Record<string, string>> = {};

/** Tags kept per item, in the author's order. Hive front-ends allow up to 10. */
export const MAX_TAGS = 10;
/** Hive's tag length limit. Longer values are not real tags. */
export const MAX_TAG_LENGTH = 24;
/** Image URLs kept per item (the card needs one; a gallery a few). */
export const MAX_IMAGES = 10;
const MAX_URL_LENGTH = 1_000;
const MAX_APP_LENGTH = 100;

export type ContentKind = "POST" | "SNAP";

/** The kind of a Hive comment from its parent author, or null for an ordinary reply. */
export function contentKindOf(parentAuthor: string): ContentKind | null {
  if (parentAuthor === "") return "POST";
  return SNAP_CONTAINERS.includes(parentAuthor) ? "SNAP" : null;
}

/**
 * Whether the mirror keeps a Hive comment: root posts except the containers' own posts (the
 * threads snaps reply to), and snaps. `isMirrored` in content.data.ts is the same rule in SQL;
 * change both together.
 */
export function isMirroredComment(author: string, parentAuthor: string): boolean {
  const kind = contentKindOf(parentAuthor);
  return kind === "SNAP" || (kind === "POST" && !SNAP_CONTAINERS.includes(author));
}

/** The identity of a Hive comment as one string, for maps and sets: `author/permlink`. */
export const contentKey = (author: string, permlink: string) => `${author}/${permlink}`;

/** A Hive comment's key from outside (a request body, an action input), checked by the chain's identifier rules. */
export const contentTargetSchema = z.object({ author: z.string().refine(isAccountName), permlink: z.string().refine(isPermlink) });
export type ContentTarget = z.infer<typeof contentTargetSchema>;

/** A `contentKey` back to its parts. */
export function parseContentKey(key: string): { author: string; permlink: string } {
  const slash = key.indexOf("/");
  return { author: key.slice(0, slash), permlink: key.slice(slash + 1) };
}

/** The community name when a category is one (`hive-NNNNNN`), else null. */
export function communityOf(category: string): string | null {
  return isCommunityName(category) ? category : null;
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
    if (cleaned === "" || cleaned.length > MAX_TAG_LENGTH || isCommunityName(cleaned)) continue;
    const tag = aliases[cleaned] ?? cleaned;
    if (!tags.includes(tag)) tags.push(tag);
    if (tags.length === MAX_TAGS) break;
  }
  return tags;
}

/**
 * The community a snap names in its `json_metadata.tags`: the first tag that is a community name
 * (`hive-NNN`), lower case, else null. The marker PeakD Snaps, Snapie, HiveSnaps, MyCommunity and
 * Sportsbites write (MyCommunity filters snaps by `tags.includes(<community>)`); stored as
 * `content.snap_community` for snaps. `normaliseTags` drops community names from the topic tags.
 */
export function taggedCommunityOf(raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const name = value.trim().toLowerCase();
    if (isCommunityName(name)) return name;
  }
  return null;
}

/**
 * A topic page's tag from an untrusted value (a URL segment): the tag as `normaliseTags` stores it,
 * or null when nothing of it is a tag (empty, too long, a community name). The one normalisation
 * for topic URLs, so `/t/Photography` and the stored `photography` agree.
 */
export function topicOf(value: string): string | null {
  return normaliseTags([value])[0] ?? null;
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
/** File extensions of pictures a body links to bare. The one list (bare image links, image URLs). */
const IMAGE_EXTENSIONS = "png|jpe?g|gif|webp|avif";
const BARE_IMAGE_URL = new RegExp(
  `(?<![("'=])\\bhttps?:\\/\\/\\S+?\\.(?:${IMAGE_EXTENSIONS})(?:\\?\\S*)?(?=\\s|$)`,
  "gi",
);
const IMAGE_PATH = new RegExp(`\\.(?:${IMAGE_EXTENSIONS})$`, "i");
/** Image hosts whose URLs have no file extension. */
const IMAGE_HOSTS = new Set(["images.hive.blog", "images.ecency.com"]);

/**
 * Whether an http(s) URL points at a picture: its path ends in an image extension, or it is on an
 * image host. A bare link to one is shown as the image (as Hive front-ends do).
 */
export function isImageUrl(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  return IMAGE_PATH.test(url.pathname) || IMAGE_HOSTS.has(url.hostname.toLowerCase());
}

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

/** `<iframe>`, `<video>` and `<source>` sources: what the renderer turns into a player when it is one we play. */
const MEDIA_SOURCE = /<(?:iframe|video|source)\b[^>]*?\bsrc\s*=\s*["']?((?:https?:)?\/\/[^"'\s>]+)/gi;
/** A line holding only a link: a bare URL (`<…>` allowed) or a markdown link, as the renderer makes a facade of it. */
const LINK_LINE = /^[ \t]*(?:<?(https?:\/\/[^\s<>]+?)>?|\[([^\]\n]*)\]\(\s*<?(https?:\/\/[^\s)>]+)>?\s*\))[ \t]*$/gim;

/**
 * The video a body leads with, or null: the first picture or player in the body, in order, when that
 * is a video we play in place (`embedOf`, the renderer's one detection). Its source URL, as written:
 * the card shows it as a video (`PostSummary.video`), and `embedOf(url, { embedded: true })`
 * validates it again when read. A player is a `<iframe>` / `<video>` source, or a link alone on its
 * line whose text is the URL (any link, for video files), the same links the renderer plays. A body
 * whose first picture comes before its video leads with the picture.
 */
export function leadVideoOf(body: string): string | null {
  const found: { index: number; video: string | null }[] = [];
  for (const pattern of [MARKDOWN_IMAGE, HTML_IMAGE, BARE_IMAGE_URL]) {
    const first = pattern.exec(body);
    pattern.lastIndex = 0;
    if (first) found.push({ index: first.index, video: null });
  }
  for (const match of body.matchAll(MEDIA_SOURCE)) {
    const source = match[1].replace(/^\/\//, "https://");
    if (embedOf(source, { embedded: true })) {
      found.push({ index: match.index, video: source });
      break;
    }
  }
  for (const match of body.matchAll(LINK_LINE)) {
    const [, bare, text, linked] = match;
    const href = bare ?? linked;
    const embed: Embed | null = embedOf(href);
    if (embed && (bare !== undefined || text.trim() === href || embed.provider === "video")) {
      found.push({ index: match.index, video: href });
      break;
    }
  }
  found.sort((a, b) => a.index - b.index);
  return found[0]?.video ?? null;
}

/**
 * The still for the video a body leads with, from the item's stored first image (`images[0]`):
 * apps that post a video write its thumbnail into json_metadata `image` (3Speak, Skatehive). Only
 * when the body leads with a video and that image is not one of the body's own pictures (then it
 * is a picture shown further down, not the video's still). Null otherwise.
 */
export function leadStillOf(body: string, image: string | null): string | null {
  if (image === null || !isStorableImageUrl(image) || leadVideoOf(body) === null) return null;
  return bodyImages(body).includes(image) ? null : image;
}

/**
 * A line that is only a link to a video we play or its 3Speak page, maybe behind "▶" or emphasis
 * ("▶ [Watch on 3speak.tv](https://3speak.tv/…)", "*[▶ Watch Video](https://play.3speak.tv/embed?…)*",
 * "[Watch clip](https://media.liketu.social/…mp4)"). Apps add one under their player; in an excerpt
 * it is noise.
 */
const VIDEO_LINK_LINE = /^[ \t]*[*_]*[ \t]*(?:▶\uFE0F?[ \t]*)?\[([^\]\n]*)\]\(\s*<?(https?:\/\/[^\s)>]+)>?\s*\)[*_]*[ \t]*$/gm;

const withoutVideoLinkLines = (body: string) => body.replace(VIDEO_LINK_LINE, (line, _text: string, href: string) => (isVideoLink(href) ? "" : line));

/** A whole `<img …>` tag, for `withoutImages`. */
const HTML_IMAGE_TAG = /<img\b[^>]*>/gi;

/** A body with its pictures taken out (markdown, `<img>` and bare image links), the same patterns as `bodyImages`. */
export function withoutImages(body: string): string {
  return body.replace(MARKDOWN_IMAGE, "").replace(HTML_IMAGE_TAG, "").replace(BARE_IMAGE_URL, "");
}

export const isStorableImageUrl = (value: unknown): value is string =>
  typeof value === "string" && /^https?:\/\//i.test(value) && value.length <= MAX_URL_LENGTH;

/** The body's images that may go into json_metadata `image`, in order: what a post's cover is chosen from. */
export const storableBodyImages = (body: string): string[] => bodyImages(body).filter(isStorableImageUrl);

/**
 * The pictures a post's cover is chosen from, in metadata order: its video's thumbnail first when it
 * carries one (src/domain/media/video-upload.ts), then the body's own images.
 */
export function coverCandidates(body: string, thumbnail: string | null | undefined = null): string[] {
  const images = storableBodyImages(body);
  return thumbnail ? [thumbnail, ...images.filter((image) => image !== thumbnail)] : images;
}

/**
 * A post's metadata images with its chosen cover first (Hive front-ends and our mirror take the
 * first `image` as the card picture). A cover that is not one of `images` changes nothing.
 */
export function withCoverFirst(images: readonly string[], cover: string | null | undefined): string[] {
  if (!cover || !images.includes(cover)) return [...images];
  return [cover, ...images.filter((image) => image !== cover)];
}

/**
 * A post's pictures for display, the cover first (the card's picture and a gallery's first slide).
 * The cover is the first http(s) URL in json_metadata `image` (most apps) or `images` (InLeo): Hive
 * front-ends write the author's chosen cover there first (PeakD's "cover image", our CoverChooser
 * through `withCoverFirst`), whether or not the body shows it (a video's thumbnail). The rest are
 * the body's own pictures in body order, the cover not repeated; a body with no pictures falls back
 * to the rest of the metadata list. At most MAX_IMAGES, deduplicated.
 */
export function contentImages(metadata: unknown, body: string): string[] {
  const listed = isRecord(metadata)
    ? [metadata.image, metadata.images].flatMap((list) => (Array.isArray(list) ? list : [])).filter(isStorableImageUrl)
    : [];
  const fromBody = storableBodyImages(body);
  const rest = fromBody.length > 0 ? fromBody : listed.slice(1);
  return [...new Set(listed.length > 0 ? [listed[0], ...rest] : rest)].slice(0, MAX_IMAGES);
}

/** Links kept in a comment's json_metadata (`links`); Hive front-ends list a handful. */
export const MAX_METADATA_LINKS = 10;
/** Mentions kept in a comment's json_metadata (`users`). */
export const MAX_METADATA_USERS = 10;

const MARKDOWN_LINK = /(?<!!)\[[^\]]*\]\(\s*<?(https?:\/\/[^\s)>]+)>?(?:\s+["'][^)]*["'])?\s*\)/gi;
const HTML_LINK = /<a\b[^>]*?\bhref\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi;
const BARE_URL = /(?<![("'=<])\bhttps?:\/\/[^\s<>"')\]]+/gi;

/**
 * Distinct http(s) links in a body that are not pictures, in order of appearance: markdown links,
 * `<a href>` and bare URLs. For `json_metadata.links` of what this app writes.
 */
export function bodyLinks(body: string): string[] {
  const found: { index: number; url: string }[] = [];
  for (const pattern of [MARKDOWN_LINK, HTML_LINK, BARE_URL]) {
    for (const match of body.matchAll(pattern)) found.push({ index: match.index, url: match[1] ?? match[0] });
  }
  found.sort((a, b) => a.index - b.index);
  const links = found.map(({ url }) => url.replace(/[.,;:!?]+$/, "")).filter((url) => !isImageUrl(url) && isStorableImageUrl(url));
  return [...new Set(links)];
}

/**
 * @mentions and #tags in plain text, the one rule (the renderer links them, json_metadata lists
 * them). A mention must be a valid account name; trailing dots and hyphens are punctuation
 * ("thanks @alice."). A tag starts with a letter (so "#1" stays text) and is at most 24
 * characters, Hive's limit. Neither may be glued to a following letter or digit.
 */
const MENTION_OR_TAG = /(^|[\s([{"'“‘,;:!?¡¿*_~])(?:@([a-z0-9][a-z0-9.-]{1,24})|#(\p{L}[\p{L}\p{N}-]{0,40}))/giu;

export interface MentionOrTag {
  kind: "mention" | "tag";
  /** The account name (lower case) or the tag as written, without `@` / `#`. */
  value: string;
  /** Where the `@` or `#` is, and how many characters the mention or tag takes, marker included. */
  start: number;
  length: number;
}

export function scanMentionsAndTags(text: string): MentionOrTag[] {
  const found: MentionOrTag[] = [];
  for (const match of text.matchAll(MENTION_OR_TAG)) {
    const [, lead, rawName, rawTag] = match;
    const start = match.index + lead.length;
    if (rawName !== undefined) {
      const name = rawName.replace(/[.-]+$/, "");
      const next = text[start + 1 + name.length];
      const glued = next !== undefined && /[\p{L}\p{N}_@]/u.test(next);
      if (isAccountName(name.toLowerCase()) && !glued) found.push({ kind: "mention", value: name.toLowerCase(), start, length: 1 + name.length });
    } else if (rawTag !== undefined && rawTag.length <= MAX_TAG_LENGTH) {
      const next = text[start + 1 + rawTag.length];
      if (!next || !/[\p{L}\p{N}_]/u.test(next)) found.push({ kind: "tag", value: rawTag, start, length: 1 + rawTag.length });
    }
  }
  return found;
}

/** Accounts a body mentions (distinct, lower case, in order), from its readable text. */
export function bodyMentions(body: string): string[] {
  const names = scanMentionsAndTags(toPlainText(body)).filter(({ kind }) => kind === "mention").map(({ value }) => value);
  return [...new Set(names)];
}

/** Hashtags in a body as normalised topic tags (`normaliseTags`), from its readable text. */
export function bodyHashtags(body: string): string[] {
  return normaliseTags(scanMentionsAndTags(toPlainText(body)).filter(({ kind }) => kind === "tag").map(({ value }) => value));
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
 * A short plain-text preview of a body: `toPlainText` without a trailing run of hashtags and without
 * lines that only link to the video the body plays (`VIDEO_LINK_LINE`), cut at
 * a word boundary near `maxLength` characters (code points, so emoji are never split) with "…".
 * A single very long word is cut hard. Display clamps it further to two or three lines.
 */
export function excerptOf(body: string, maxLength: number = EXCERPT_MAX_LENGTH): string {
  const text = toPlainText(withoutVideoLinkLines(body)).replace(TRAILING_HASHTAGS, "").trim();
  const chars = Array.from(text);
  if (chars.length <= maxLength) return text;
  let cut = chars.slice(0, maxLength).join("");
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > maxLength * 0.6) cut = cut.slice(0, lastSpace);
  return `${cut.replace(/[\s.,;:!?…–—-]+$/u, "")}…`;
}

/**
 * A body's template: lower case, URLs, mentions and numbers blanked, whitespace collapsed. Two
 * bodies written from one template (a step report, a bot's reply) have the same skeleton. The one
 * normalisation behind `bodyFingerprint` and `replyFingerprint`.
 */
function templateSkeleton(body: string): string {
  return body
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "u")
    .replace(/@[a-z0-9.-]+/g, "@")
    .replace(/\d+([.,]\d+)*/g, "0")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A fingerprint of a body's template (`templateSkeleton`, then FNV-1a 64-bit as hex). Step reports
 * and templated game posts from one app share it, which is an input to app-generated detection
 * (RECOMMENDER.md §6).
 */
export function bodyFingerprint(body: string): string {
  return fnv1a64(templateSkeleton(body));
}

/**
 * Characters of the skeleton a reply fingerprint covers. Bots open every reply the same way and
 * vary the rest (amounts, badge names, a stats table), so the opening is what repeats; measured
 * on a week of replies (2026-12-20): 60 characters separates templated accounts from people.
 */
export const REPLY_TEMPLATE_PREFIX = 60;

/** A fingerprint of how a reply opens: the first REPLY_TEMPLATE_PREFIX characters of its skeleton. */
export function replyFingerprint(body: string): string {
  return fnv1a64(Array.from(templateSkeleton(body)).slice(0, REPLY_TEMPLATE_PREFIX).join(""));
}

/**
 * Month and weekday names (en, es, pt, de, fr, it) blanked in a title fingerprint, so
 * "Campfire — Dec 20" and "Campfire — Dec 21" match. Lower case, accents as written.
 */
const DATE_WORDS = new Set(
  [
    "january february march april may june july august september october november december",
    "jan feb mar apr jun jul aug sep sept oct nov dec",
    "enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre",
    "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro",
    "januar februar märz mai juni juli oktober dezember",
    "janvier février mars avril juin juillet août septembre octobre novembre décembre",
    "gennaio febbraio aprile maggio giugno luglio settembre ottobre dicembre",
    "monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun",
    "lunes martes miércoles jueves viernes sábado domingo",
    "segunda terça quarta quinta sexta",
    "montag dienstag mittwoch donnerstag freitag samstag sonntag",
    "lundi mardi mercredi jeudi vendredi samedi dimanche",
  ]
    .join(" ")
    .split(" "),
);
/** A title fingerprint needs this many letters left after blanking, else it says nothing. */
const TITLE_FINGERPRINT_MIN_LETTERS = 5;
const TITLE_FINGERPRINT_MAX_LENGTH = 100;

/**
 * A post title with dates and numbers blanked: lower case, words of letters only, each number or
 * month / weekday name replaced by `#` (runs of them by one `#`). "HiveGrove Campfire — Dec 20,
 * 2026" → "hivegrove campfire #". Recurring series share it (RECOMMENDER.md §6). Null when fewer
 * than TITLE_FINGERPRINT_MIN_LETTERS letters remain (empty, numeric or emoji-only titles), so such
 * titles never form a series. Stored readable, at most TITLE_FINGERPRINT_MAX_LENGTH characters.
 */
export function titleFingerprint(title: string): string | null {
  const words: string[] = [];
  for (const token of title.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (token === "") continue;
    const blank = /\p{N}/u.test(token) || DATE_WORDS.has(token);
    const word = blank ? "#" : token;
    if (!(word === "#" && words.at(-1) === "#")) words.push(word);
  }
  const letters = words.join("").replace(/#/g, "").length;
  if (letters < TITLE_FINGERPRINT_MIN_LETTERS) return null;
  return Array.from(words.join(" ")).slice(0, TITLE_FINGERPRINT_MAX_LENGTH).join("");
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

/** An edit within this long of publishing is not shown as one (apps often save a post twice). */
const EDIT_GRACE_MS = 60_000;

/** When to show content as edited: its last edit as ISO 8601, or null when it was not edited after publishing. */
export function displayedEditTime(createdAt: Date, editedAt: Date | null): string | null {
  return editedAt !== null && editedAt.getTime() - createdAt.getTime() > EDIT_GRACE_MS ? editedAt.toISOString() : null;
}

/** Whole days left in the payout window at `asOf` (0 on the last day), or null once it has closed. */
export function payoutDaysLeft(createdAt: Date, asOf: Date): number | null {
  if (isPaidOut(createdAt, asOf)) return null;
  const left = createdAt.getTime() + PAYOUT_WINDOW_DAYS * 86_400_000 - asOf.getTime();
  return Math.floor(left / 86_400_000);
}

const payoutFormatters = new Map<string, Intl.NumberFormat>();

/**
 * The one dollar display: milli-HBD as dollars ("$14.99"), as Hive front-ends show it. Every dollar
 * value goes through it (payouts, vote estimates, the wallet's estimated value, alerts). Always a
 * bare "$" right before the number (owner, 2026-12-29: never "US$"), the number in the reader's
 * locale ("$14,99" in pt-BR and es), which `style: "currency"` cannot give (pt-BR writes
 * "US$ 14,99", es "14,99 US$"). Two decimals; amounts under one cent keep three ("$0.003") so a
 * small payout does not read as zero.
 */
export function formatPayout(milliHbd: bigint, locale: string): string {
  const tiny = milliHbd > BigInt(0) && milliHbd < BigInt(10);
  const key = `${locale}:${tiny ? 3 : 2}`;
  let formatter = payoutFormatters.get(key);
  if (!formatter) {
    const digits = tiny ? 3 : 2;
    formatter = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    payoutFormatters.set(key, formatter);
  }
  const negative = milliHbd < BigInt(0);
  const amount = formatter.format(Math.abs(Number(milliHbd)) / 1000);
  return `${negative ? "-" : ""}$${amount}`;
}

/**
 * What the vote badge shows: the pending payout, or the final amount once paid out. Data only: the
 * component writes it with `formatPayout` in the reader's locale, so a cached DTO serves every
 * language (docs/I18N.md §3).
 */
export interface PayoutDisplay {
  paidOut: boolean;
  /** The amount shown, in milli-HBD: the base of an optimistic vote estimate (display only, never ranking). */
  milliHbd: number;
}

export function payoutDisplay(content: { createdAt: Date; pendingPayoutHbd: bigint; payoutHbd: bigint }, asOf: Date): PayoutDisplay {
  const paidOut = isPaidOut(content.createdAt, asOf);
  return { paidOut, milliHbd: Number(paidOut ? content.payoutHbd : content.pendingPayoutHbd) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------------------------
// A list that continues past the mirror, newest first: an author's profile tabs, a community's or a
// topic's New. The mirror for the recent pages, then the chain (HafSQL, or the Hive API).

/** A Hive comment's key, as a cursor carries it. */
const keySchema = z.object({ author: z.string().min(1).max(16), permlink: z.string().min(1).max(256) });

/**
 * Where an archive list's next page starts. `mirror`: a keyset on our mirror's (createdAt, id), as
 * New uses. `chain`: past the mirror, before a hivemind post id (`beforeId`), and on the first chain
 * page also before the oldest item the mirror showed (`createdBefore`), so nothing appears twice.
 * `last` is the key of the last item shown: where the Hive API fallback continues
 * (`bridge.get_ranked_posts` pages by key, not by id), and where HafSQL continues when the page
 * before came from the fallback (no id then). Lists whose chain read has no fallback (an author's)
 * leave it out.
 */
const archiveCursorSchema = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("mirror"), createdAt: z.iso.datetime(), id: z.number().int() }),
  z.object({
    phase: z.literal("chain"),
    beforeId: z.number().int().positive().nullable(),
    createdBefore: z.iso.datetime().nullable(),
    last: keySchema.optional(),
  }),
]);
export type ArchiveCursor = z.infer<typeof archiveCursorSchema>;

/** Longest archive cursor accepted (a chain cursor with the longest key Hive allows). */
export const ARCHIVE_CURSOR_MAX_LENGTH = 640;

export const encodeArchiveCursor = (cursor: ArchiveCursor): string => toBase64Url(JSON.stringify(cursor));

/** The cursor, or null for anything malformed (= the first page). */
export function decodeArchiveCursor(value: string | null | undefined): ArchiveCursor | null {
  if (!value || value.length > ARCHIVE_CURSOR_MAX_LENGTH) return null;
  try {
    const parsed = archiveCursorSchema.safeParse(JSON.parse(fromBase64Url(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Whether a cursor (encoded) asks for a page past the mirror: what the archive's rate limit counts. */
export const isChainCursor = (value: string): boolean => decodeArchiveCursor(value)?.phase === "chain";

/** Where a chain page continues (`ArchiveCursor`'s chain phase, decoded). */
export interface ChainAfter {
  beforeId: number | null;
  createdBefore: Date | null;
  last?: { author: string; permlink: string } | null;
}

/** A chain source's "next": before a hivemind id, or the end (lists that page by id only). */
export const afterId = (beforeId: number | null): ChainAfter | null => (beforeId === null ? null : { beforeId, createdBefore: null });

/** What an archive page needs from the mirror and from the chain; each returns rows in newest-first order. */
export interface ArchivePageSources<MirrorRow extends ArchiveMirrorRow, ChainItem extends ArchiveKeyed> {
  /** Up to `limit` mirror rows after the keyset (null = from the newest). */
  mirror: (after: { createdAt: Date; id: number } | null, limit: number) => Promise<MirrorRow[]>;
  /**
   * One chain page of at most `limit` items after `after`, and where the next starts (null: the
   * chain's end). Null when the chain cannot be read now (HafSQL unavailable and no fallback).
   */
  chain: (after: ChainAfter, limit: number) => Promise<{ items: ChainItem[]; next: ChainAfter | null } | null>;
}

/** An item's content key, when it has one (`contentKey`): what the pager de-duplicates by. */
export type ArchiveKeyed = { author?: string; permlink?: string };

/** A mirror row as the archive pager reads it: its keyset, and its key when it has one. */
export type ArchiveMirrorRow = ArchiveKeyed & { created_at: Date; id: number };

const keyOfItem = ({ author, permlink }: ArchiveKeyed): string | null => (author && permlink ? contentKey(author, permlink) : null);

export interface ArchivePageResult<MirrorRow, ChainItem> {
  mirror: MirrorRow[];
  chain: ChainItem[];
  nextCursor: ArchiveCursor | null;
  /** The page needed the chain and could not read it (the list shows a notice; the cursor retries). */
  chainUnavailable?: true;
}

export interface ArchivePageOptions {
  /**
   * Whether a first page with fewer mirror rows than a page is filled from the chain at once
   * (default), or returned as it is with a chain cursor, so the page paints from the mirror and
   * streams the chain's part in behind its own Suspense boundary (a community's or topic's New).
   */
  fillFirstPage?: boolean;
}

/**
 * The ONE pagination of a list over the mirror and the chain (an author's posts, snaps and
 * comments; a community's and a topic's New). Recent pages come from the mirror (bodies, counts
 * and moderation already there, no HafSQL); when the list's mirrored items run out, the same page
 * is filled from the chain with what is older than the last one shown, and later pages continue on
 * the chain until the chain ends. A quiet author or community (nothing in the mirror's window) gets
 * a first page from the chain at once, never an empty one (with `fillFirstPage: false`, a cursor to
 * it).
 */
export async function archivePage<MirrorRow extends ArchiveMirrorRow, ChainItem extends ArchiveKeyed>(
  cursor: ArchiveCursor | null,
  size: number,
  sources: ArchivePageSources<MirrorRow, ChainItem>,
  { fillFirstPage = true }: ArchivePageOptions = {},
): Promise<ArchivePageResult<MirrorRow, ChainItem>> {
  if (cursor?.phase === "chain") {
    const createdBefore = cursor.createdBefore === null ? null : new Date(cursor.createdBefore);
    const after = { beforeId: cursor.beforeId, createdBefore, last: cursor.last ?? null };
    const page = await sources.chain(after, size);
    // The chain cannot be read now: nothing this time, and the same place next time.
    if (page === null) return { mirror: [], chain: [], nextCursor: chainCursor(after), chainUnavailable: true };
    return { mirror: [], chain: page.items, nextCursor: chainCursor(page.next) };
  }
  const after = cursor ? { createdAt: new Date(cursor.createdAt), id: cursor.id } : null;
  const rows = await sources.mirror(after, size + 1);
  if (rows.length > size) {
    const last = rows[size - 1];
    return { mirror: rows.slice(0, size), chain: [], nextCursor: { phase: "mirror", createdAt: last.created_at.toISOString(), id: last.id } };
  }
  // The mirror ends here: the chain continues below the oldest item shown.
  const lastRow = rows.at(-1);
  const handover: ChainAfter = {
    beforeId: null,
    createdBefore: lastRow?.created_at ?? after?.createdAt ?? null,
    last: lastRow?.author && lastRow.permlink ? { author: lastRow.author, permlink: lastRow.permlink } : null,
  };
  if (rows.length === size || (cursor === null && !fillFirstPage)) return { mirror: rows, chain: [], nextCursor: chainCursor(handover) };
  const page = await sources.chain(handover, size - rows.length);
  // The chain cannot be read now: the mirror's rows, and the chain's part on the next page.
  if (page === null) return { mirror: rows, chain: [], nextCursor: chainCursor(handover), chainUnavailable: true };
  // The chain starts after the mirror's last item by key (exclusive); an item both sources hold is
  // still shown once, from the mirror (the browser's list de-duplicates across pages: `uniqueItems`).
  const mirrored = new Set(rows.map(keyOfItem));
  const chain = page.items.filter((item) => {
    const key = keyOfItem(item);
    return key === null || !mirrored.has(key);
  });
  return { mirror: rows, chain, nextCursor: chainCursor(page.next) };
}

function chainCursor(next: ChainAfter | null): ArchiveCursor | null {
  if (next === null) return null;
  return {
    phase: "chain",
    beforeId: next.beforeId,
    createdBefore: next.createdBefore?.toISOString() ?? null,
    ...(next.last ? { last: next.last } : {}),
  };
}

import { isPermlink } from "./hive-identifiers";

/**
 * Permlink generation: the ONE home (CLAUDE.md §4). Pure; the browser generates the permlink of a
 * new comment once, and both signing routes build the same operation from it (the server only
 * validates it). A permlink must be new for its author: the chain treats a `comment` with an
 * existing (author, permlink) as an EDIT of that comment, so a collision would overwrite one of
 * the user's own comments. The generated suffix (milliseconds in base 36 plus random characters)
 * makes that practically impossible.
 */

/** Hive's permlink limit (HIVE_MAX_PERMLINK_LENGTH is 256 bytes; we stay under it). */
export const MAX_PERMLINK_LENGTH = 255;
/** Characters of a title kept in a post permlink before the suffix. */
const TITLE_SLUG_LENGTH = 200;
const RANDOM_LENGTH = 4;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Random lower-case letters and digits. `random` returns [0, 1) (replaceable in tests). */
function randomChars(length: number, random: () => number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += ALPHABET[Math.floor(random() * ALPHABET.length) % ALPHABET.length];
  return out;
}

/** The unique tail of every generated permlink: time in base 36 and random characters. */
function suffix(now: Date, random: () => number): string {
  return `${now.getTime().toString(36)}${randomChars(RANDOM_LENGTH, random)}`;
}

/** Lower-case letters, digits and single hyphens from any text (accents dropped), trimmed of hyphens. */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * A reply's permlink, Hive style: `re-<parent author>-<suffix>` (the parent author's dots become
 * hyphens, as permlinks have no dots in new content), e.g. `re-alice-mjq3k2x1b4zq`.
 */
export function replyPermlink(parentAuthor: string, now: Date = new Date(), random: () => number = Math.random): string {
  const permlink = `re-${slugify(parentAuthor)}-${suffix(now, random)}`;
  return permlink.slice(0, MAX_PERMLINK_LENGTH);
}

/** A root post's permlink: the title as a slug and the suffix (`my-first-post-mjq3k2x1b4zq`). */
export function postPermlink(title: string, now: Date = new Date(), random: () => number = Math.random): string {
  const slug = slugify(title).slice(0, TITLE_SLUG_LENGTH).replace(/-+$/, "");
  return slug ? `${slug}-${suffix(now, random)}` : suffix(now, random);
}

/** Whether a permlink is one this app may write for NEW content: our charset and length, no dots or underscores. */
export function isNewPermlink(permlink: string): boolean {
  return permlink.length <= MAX_PERMLINK_LENGTH && /^[a-z0-9][a-z0-9-]*$/.test(permlink) && isPermlink(permlink);
}

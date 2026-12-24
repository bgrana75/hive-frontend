import { z } from "zod";

import { commentBodySchema, commentOperation, MAX_TITLE_LENGTH, utf8Length } from "@/domain/comment/comment-operation";
import type { CommunityRef } from "@/domain/community/community";
import { communityOf, contentImages, MAX_TAG_LENGTH, MAX_TAGS, normaliseTags, storableBodyImages, topicOf } from "@/domain/content/content";
import { isPermlink } from "@/domain/content/hive-identifiers";
import { isNewPermlink } from "@/domain/content/permlink";
import type { CommentOperation } from "@/lib/hive-operations";

/**
 * Writing a root post (and editing one): the input rules and the ONE builder of its `comment`
 * operation, shared by the composer (wallet route) and the server signer (signing.ts registry), so
 * both send the same bytes. A root post is a `comment` with an empty `parent_author`; its
 * `parent_permlink` is its category: the community (`hive-NNN`) when posted into one, else its
 * first tag. Default rewards only: no `comment_options`, no beneficiaries (docs/AUTH.md §9).
 *
 * Tags: typed text goes through the ONE tag normaliser (`topicOf`, over `normaliseTags`: the same
 * rule as topic pages), then must also be a tag every Hive front-end accepts and a valid category:
 * ASCII lower-case letters, digits and hyphens (a write rule on top, not a second normaliser).
 * The community is never a tag here; `commentMetadata` puts it first in `json_metadata.tags`.
 */

/** A post tag as written by this app: ASCII letters, digits and hyphens (the category must be a permlink). */
const POST_TAG = /^[a-z0-9][a-z0-9-]*$/;

/** Whether a (normalised) tag may be written on a post. */
export const isPostTag = (tag: string) => tag.length <= MAX_TAG_LENGTH && POST_TAG.test(tag) && communityOf(tag) === null;

/** Why typed text is not a tag: a community name (chosen under "Post to"), too long, or other characters. */
export type PostTagProblem = "community" | "too-long" | "format";

/** Typed text as a post tag: normalised, or the reason it cannot be one. Null for blank text. */
export function parsePostTag(raw: string): { ok: true; tag: string } | { ok: false; problem: PostTagProblem } | null {
  const plain = raw.trim().toLowerCase().replace(/^#+/, "");
  if (plain === "") return null;
  if (communityOf(plain) !== null) return { ok: false, problem: "community" };
  const tag = topicOf(raw);
  if (tag === null) return { ok: false, problem: plain.length > MAX_TAG_LENGTH ? "too-long" : "format" };
  return isPostTag(tag) ? { ok: true, tag } : { ok: false, problem: "format" };
}

/** How many topic tags a post may have: MAX_TAGS in all, the community counting as one. */
export const postTagLimit = (community: string | null) => MAX_TAGS - (community === null ? 0 : 1);

/** A new post's category: its community, else its first tag; null when it has neither yet. */
export const postCategory = (community: string | null, tags: readonly string[]): string | null => community ?? tags[0] ?? null;

/** Longest title, in UTF-8 bytes (Hive allows under 256). */
export const MAX_POST_TITLE_BYTES = MAX_TITLE_LENGTH;

export const postTitleSchema = z
  .string()
  .refine((value) => value.trim() !== "", "empty")
  .refine((value) => utf8Length(value) <= MAX_POST_TITLE_BYTES, "too-long");

/**
 * A new post or an edit of one from outside (an action input). The author is always the session's
 * account. `category` is the post's `parent_permlink`: for a new post it must be the community or
 * the first tag; an edit sends the post's existing category (the chain refuses a change of parent).
 * `cover` (optional) is the card picture the author chose: it must be one of the body's own images
 * (`storableBodyImages`), never any other URL; it only reorders metadata `image`.
 */
export const postInputSchema = z
  .object({
    mode: z.enum(["create", "edit"]),
    permlink: z.string().refine(isPermlink),
    title: postTitleSchema,
    body: commentBodySchema,
    tags: z.array(z.string().refine(isPostTag)).max(MAX_TAGS),
    community: z
      .string()
      .refine((name) => communityOf(name) !== null)
      .nullable(),
    category: z.string().refine(isPermlink),
    cover: z.string().nullable().optional(),
  })
  .superRefine((input, context) => {
    const issue = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    if (input.mode === "create" && !isNewPermlink(input.permlink)) issue("permlink", "invalid");
    if (new Set(input.tags).size !== input.tags.length) issue("tags", "duplicate");
    if (input.tags.length > postTagLimit(input.community)) issue("tags", "too-many");
    if (input.community !== null && input.category !== input.community) issue("category", "not-community");
    if (input.cover != null && !storableBodyImages(input.body).includes(input.cover)) issue("cover", "not-in-body");
    if (input.mode === "create" && input.community === null) {
      if (input.tags.length === 0) issue("tags", "required");
      else if (input.category !== input.tags[0]) issue("category", "not-first-tag");
    }
  });
export type PostInput = z.infer<typeof postInputSchema>;

/** The `comment` operation of a root post or its edit, from a validated input. */
export function postOperation(author: string, input: PostInput, app: string): CommentOperation {
  return commentOperation(
    author,
    {
      parentAuthor: "",
      parentPermlink: input.category,
      permlink: input.permlink,
      title: input.title.trim(),
      body: input.body,
      tags: input.tags,
      community: input.community,
      cover: input.cover ?? null,
    },
    app,
  );
}

/** One of the viewer's posts as the composer edits it: its current text, tags and fixed place. */
export interface EditablePost {
  permlink: string;
  title: string;
  body: string;
  tags: string[];
  /** The post's category (`parent_permlink`), sent back unchanged with the edit. */
  category: string;
  community: CommunityRef | null;
  /** The post's current card picture when it is one of the body's images and not already the first; else null. */
  cover: string | null;
}

/**
 * The cover a post already has, for editing: its first metadata image (what cards show) when that
 * is one of the body's images other than the first; null when the default (the first) applies.
 */
export function currentCover(metadata: unknown, body: string): string | null {
  const images = storableBodyImages(body);
  const shown = contentImages(metadata, body)[0];
  return shown !== undefined && shown !== images[0] && images.includes(shown) ? shown : null;
}

/** The cover a post sends: the chosen image when it is in the body and not already the first; else null (the default). */
export function coverToSend(body: string, chosen: string | null | undefined): string | null {
  const images = storableBodyImages(body);
  return chosen && chosen !== images[0] && images.includes(chosen) ? chosen : null;
}

/**
 * A post's `json_metadata.tags` as editable topic tags: normalised by the ONE normaliser (which
 * drops the community), only those this app can write, within the post's tag limit.
 */
export function editableTags(rawTags: unknown, community: string | null): string[] {
  return normaliseTags(rawTags).filter(isPostTag).slice(0, postTagLimit(community));
}

/** What is wrong with a post before it is sent, per field (the composer's messages); empty when it can be sent. */
export interface PostFormProblems {
  title?: "empty" | "too-long";
  tags?: "required" | "too-many";
}

/**
 * The composer's checks, the same rules as `postInputSchema`, per field: a title within the limit;
 * a new post outside a community needs a tag (its category); at most `postTagLimit` tags. The body's
 * own checks (empty, too long) are the markdown composer's.
 */
export function postFormProblems({ mode, title, tags, community }: { mode: "create" | "edit"; title: string; tags: readonly string[]; community: string | null }): PostFormProblems {
  const problems: PostFormProblems = {};
  if (title.trim() === "") problems.title = "empty";
  else if (utf8Length(title.trim()) > MAX_POST_TITLE_BYTES) problems.title = "too-long";
  if (tags.length > postTagLimit(community)) problems.tags = "too-many";
  else if (mode === "create" && community === null && tags.length === 0) problems.tags = "required";
  return problems;
}

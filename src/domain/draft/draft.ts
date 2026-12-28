import { z } from "zod";

import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { toCommunityRef, type CommunityRef } from "@/domain/community/community";
import { excerptOf, MAX_TAG_LENGTH, MAX_TAGS, wordCount } from "@/domain/content/content";
import { isCommunityName } from "@/domain/content/hive-identifiers";
import { MAX_POST_TITLE_BYTES } from "@/domain/post/post-operation";

/**
 * Drafts and templates of posts (Create post): private, off-chain, one row per account and draft
 * in our table `post_draft`, kept so a post in progress follows its author to any device and
 * survives a reload, a crash or an expired session. A template is the same shape kept as a
 * starting point (`kind`), with a name. Pure; the DAL is `draft.data.ts`, the Server Actions
 * `draft.actions.ts`, the composer's side `src/components/post/use-post-draft.ts`.
 *
 * The composer also keeps an on-device copy of the draft it is writing (the safety net when the
 * server cannot be reached); `reconcileDrafts` decides between the two copies.
 */

export const DRAFT_KINDS = ["draft", "template"] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

/** At most this many of each kind per account (a full list refuses a NEW one; existing ones still save). */
export const DRAFT_LIMITS: Readonly<Record<DraftKind, number>> = { draft: 50, template: 20 };

/** A template's name, in characters. */
export const MAX_TEMPLATE_NAME_LENGTH = 80;

/** A draft untouched this long may be deleted (proposed retention; no purge is built yet). */
export const DRAFT_RETENTION_DAYS = 365;

/** The auto-save waits this long after the last keystroke. */
export const DRAFT_SAVE_DELAY_MS = 2_000;

/** Characters of the body shown for a draft without a title. */
const LIST_EXCERPT_LENGTH = 120;

/** What a draft holds: the composer's fields. The body holds what the author wrote (pictures and video blocks as text); never an upload's state. */
export const draftContentSchema = z.object({
  title: z.string().refine((title) => utf8Length(title) <= MAX_POST_TITLE_BYTES, "too-long"),
  body: z.string().refine((body) => utf8Length(body) <= MAX_COMMENT_BODY_BYTES, "too-long"),
  tags: z.array(z.string().min(1).max(MAX_TAG_LENGTH)).max(MAX_TAGS),
  community: z.object({ name: z.string().refine(isCommunityName), title: z.string().max(200) }).nullable(),
  /** The chosen cover picture (one of the body's images), or null for the first. */
  cover: z.string().max(2_000).nullable(),
  /** "Also show on my blog" for a post into a community. */
  showOnBlog: z.boolean(),
});
export type DraftContent = z.infer<typeof draftContentSchema>;

/** A draft's id: made by the browser that starts it (a UUID), so the device copy and the server copy share it. */
export const draftIdSchema = z.uuid();

export const saveDraftInputSchema = draftContentSchema.extend({
  id: draftIdSchema,
  kind: z.enum(DRAFT_KINDS),
  /** A template's name (null for a draft). */
  name: z.string().trim().min(1).max(MAX_TEMPLATE_NAME_LENGTH).nullable(),
});
export type SaveDraftInput = z.infer<typeof saveDraftInputSchema>;

export const renameTemplateInputSchema = z.object({ id: draftIdSchema, name: z.string().trim().min(1).max(MAX_TEMPLATE_NAME_LENGTH) });

/** A whole draft (to open it in the composer). */
export interface Draft extends DraftContent {
  id: string;
  kind: DraftKind;
  name: string | null;
  /** When it was last saved (ISO). */
  updatedAt: string;
}

/** A row of the drafts or templates list. */
export interface DraftSummary {
  id: string;
  kind: DraftKind;
  /** The template's name, else the title, else the body's first words (empty for a draft with neither). */
  label: string;
  community: CommunityRef | null;
  words: number;
  updatedAt: string;
}

/** A draft as the list shows it. The one place a draft becomes a list row. */
export function draftSummaryOf(draft: Draft): DraftSummary {
  const title = draft.title.trim();
  const label = draft.kind === "template" && draft.name ? draft.name : title !== "" ? title : excerptOf(draft.body, LIST_EXCERPT_LENGTH);
  return {
    id: draft.id,
    kind: draft.kind,
    label,
    community: draft.community ? toCommunityRef(draft.community.name, draft.community.title) : null,
    words: wordCount(draft.body),
    updatedAt: draft.updatedAt,
  };
}

/** Only a draft's content fields (a stored draft or a timed copy carries more: id, times). */
export const draftContentOf = (draft: DraftContent): DraftContent => ({
  title: draft.title,
  body: draft.body,
  tags: draft.tags,
  community: draft.community ? { name: draft.community.name, title: draft.community.title } : null,
  cover: draft.cover,
  showOnBlog: draft.showOnBlog,
});

/** Nothing written yet (a community or an option alone is not worth keeping). */
export const isBlankDraft = (content: Pick<DraftContent, "title" | "body" | "tags">) =>
  content.title.trim() === "" && content.body.trim() === "" && content.tags.length === 0;

const sameContent = (a: DraftContent, b: DraftContent) =>
  a.title === b.title &&
  a.body === b.body &&
  a.cover === b.cover &&
  a.showOnBlog === b.showOnBlog &&
  (a.community?.name ?? null) === (b.community?.name ?? null) &&
  a.tags.length === b.tags.length &&
  a.tags.every((tag, index) => tag === b.tags[index]);

/** A copy of a draft with when it was last edited (ms since the epoch). */
export type TimedDraft = DraftContent & { editedAt: number };

export type DraftReconciliation =
  /** Keep this copy; `other` is the losing copy when it holds different text, to keep as its own draft (never dropped). */
  | { keep: "device" | "server"; other: TimedDraft | null };

/**
 * Which copy of one draft the composer shows when it has both: the one edited last wins. The
 * losing copy, when it holds different, non-blank text, is returned so the caller keeps it as a
 * separate draft: text is never dropped silently. Equal copies keep the server's (nothing to do).
 */
export function reconcileDrafts(device: TimedDraft, server: TimedDraft): DraftReconciliation {
  if (sameContent(device, server)) return { keep: "server", other: null };
  const keep = device.editedAt > server.editedAt ? "device" : "server";
  const loser = keep === "device" ? server : device;
  return { keep, other: isBlankDraft(loser) ? null : loser };
}

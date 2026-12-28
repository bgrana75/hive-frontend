import "server-only";

import { getDb } from "@/server/db";

import { DRAFT_LIMITS, draftSummaryOf, type Draft, type DraftKind, type DraftSummary, type SaveDraftInput } from "./draft";

/**
 * The drafts DAL (table `post_draft`). Every function acts for an account the caller took from the
 * session; a draft is never shown to anyone else, never cached and never logged. A row is found by
 * (account, id) only, so an id from another account's browser can never reach that account's rows.
 */

interface DraftRow {
  id: string;
  kind: string;
  name: string | null;
  title: string;
  body: string;
  tags: string[];
  communityName: string | null;
  communityTitle: string | null;
  cover: string | null;
  showOnBlog: boolean;
  updatedAt: Date;
}

/** The ONE place a stored row becomes a Draft. */
function toDraft(row: DraftRow): Draft {
  return {
    id: row.id,
    kind: row.kind === "template" ? "template" : "draft",
    name: row.name,
    title: row.title,
    body: row.body,
    tags: row.tags ?? [],
    community: row.communityName ? { name: row.communityName, title: row.communityTitle ?? row.communityName } : null,
    cover: row.cover,
    showOnBlog: row.showOnBlog,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type SaveDraftResult =
  | { status: "saved"; updatedAt: string }
  /** A NEW draft (or template) past the account's cap (DRAFT_LIMITS). */
  | { status: "full"; limit: number }
  /** The id is the account's other kind (a draft saved as a template, or the reverse). */
  | { status: "invalid" };

/** Creates or updates one of the account's drafts (or templates), by its id. */
export async function saveDraft(account: string, input: SaveDraftInput, now: Date = new Date()): Promise<SaveDraftResult> {
  const db = getDb();
  const fields = {
    kind: input.kind,
    name: input.kind === "template" ? input.name : null,
    title: input.title,
    body: input.body,
    tags: input.tags,
    communityName: input.community?.name ?? null,
    communityTitle: input.community?.title ?? null,
    cover: input.cover,
    showOnBlog: input.showOnBlog,
    updatedAt: now,
  };
  const existing = await db.postDraft.findFirst({ where: { account, id: input.id } });
  if (existing) {
    if (existing.kind !== input.kind) return { status: "invalid" };
    await db.postDraft.updateMany({ where: { account, id: input.id }, data: fields });
    return { status: "saved", updatedAt: now.toISOString() };
  }
  const limit = DRAFT_LIMITS[input.kind];
  if ((await db.postDraft.count({ where: { account, kind: input.kind } })) >= limit) return { status: "full", limit };
  await db.postDraft.create({ data: { account, id: input.id, ...fields } });
  return { status: "saved", updatedAt: now.toISOString() };
}

/** One of the account's drafts or templates, or null. */
export async function getDraft(account: string, id: string): Promise<Draft | null> {
  const row = await getDb().postDraft.findFirst({ where: { account, id } });
  return row ? toDraft(row) : null;
}

/** The account's drafts (or templates), last edited first. At most the cap's worth. */
export async function listDrafts(account: string, kind: DraftKind): Promise<DraftSummary[]> {
  const rows = await getDb().postDraft.findMany({ where: { account, kind }, orderBy: { updatedAt: "desc" }, take: DRAFT_LIMITS[kind] });
  return rows.map((row) => draftSummaryOf(toDraft(row)));
}

/** Deletes one of the account's drafts or templates (nothing when it is not theirs or already gone). */
export async function deleteDraft(account: string, id: string): Promise<void> {
  await getDb().postDraft.deleteMany({ where: { account, id } });
}

/** Renames one of the account's templates; false when there is no such template. */
export async function renameTemplate(account: string, id: string, name: string): Promise<boolean> {
  const { count } = await getDb().postDraft.updateMany({ where: { account, id, kind: "template" }, data: { name } });
  return count > 0;
}

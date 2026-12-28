"use server";

import { z } from "zod";

import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { authorizeAction } from "@/domain/session/session.data";
import type { ActionResult } from "@/domain/session/session";
import { createLogger } from "@/server/logger";

import { DRAFT_KINDS, draftIdSchema, renameTemplateInputSchema, saveDraftInputSchema, type Draft, type DraftSummary } from "./draft";
import { deleteDraft, getDraft, listDrafts, renameTemplate, saveDraft } from "./draft.data";

const log = createLogger("draft.actions");

/**
 * The composer's and the drafts page's Server Actions. Each checks origin and session first
 * (`authorizeAction`); the owner is always the session's account, never the input; writes and
 * reads have their own rate limits. A draft's text is never logged. Errors are codes the UI maps to
 * words: `not-logged-in` (the session ended: the composer keeps the text on the device),
 * `rate-limited`, `full` (the cap), `invalid-input`, `not-found`, `failed`.
 */

async function authorized(bucket: "draftWrite" | "draftRead"): Promise<{ ok: true; account: string } | { ok: false; error: string }> {
  const auth = await authorizeAction();
  if (!auth.ok) return { ok: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit(bucket, `account:${account}`)).allowed) return { ok: false, error: "rate-limited" };
  return { ok: true, account };
}

const failure = (what: string, error: unknown): { success: false; error: string } => {
  log.error(`${what} failed: ${error instanceof Error ? error.name : "unknown"}`);
  return { success: false, error: "failed" };
};

/** Saves a draft or template (the auto-save, "Save as template"). Returns when the server saved it. */
export async function saveDraftAction(input: unknown): Promise<ActionResult<{ updatedAt: string }>> {
  const parsed = saveDraftInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorized("draftWrite");
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    const result = await saveDraft(auth.account, parsed.data);
    if (result.status === "full") return { success: false, error: "full" };
    if (result.status === "invalid") return { success: false, error: "invalid-input" };
    return { success: true, data: { updatedAt: result.updatedAt } };
  } catch (error) {
    return failure("saveDraft", error);
  }
}

/** One of the viewer's drafts or templates (null when it is gone). */
export async function loadDraft(id: unknown): Promise<ActionResult<Draft | null>> {
  const parsed = draftIdSchema.safeParse(id);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorized("draftRead");
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    return { success: true, data: await getDraft(auth.account, parsed.data) };
  } catch (error) {
    return failure("loadDraft", error);
  }
}

/** The viewer's drafts or templates (the composer's "Start from template" list). */
export async function loadDraftList(kind: unknown): Promise<ActionResult<DraftSummary[]>> {
  const parsed = z.enum(DRAFT_KINDS).safeParse(kind);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorized("draftRead");
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    return { success: true, data: await listDrafts(auth.account, parsed.data) };
  } catch (error) {
    return failure("listDrafts", error);
  }
}

/** Deletes one of the viewer's drafts or templates (the list's Delete; a draft whose post is on chain). */
export async function deleteDraftAction(id: unknown): Promise<ActionResult> {
  const parsed = draftIdSchema.safeParse(id);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorized("draftWrite");
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    await deleteDraft(auth.account, parsed.data);
    return { success: true, data: undefined };
  } catch (error) {
    return failure("deleteDraft", error);
  }
}

/** Renames one of the viewer's templates. */
export async function renameTemplateAction(input: unknown): Promise<ActionResult> {
  const parsed = renameTemplateInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorized("draftWrite");
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    return (await renameTemplate(auth.account, parsed.data.id, parsed.data.name)) ? { success: true, data: undefined } : { success: false, error: "not-found" };
  } catch (error) {
    return failure("renameTemplate", error);
  }
}

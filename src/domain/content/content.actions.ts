"use server";

import { z } from "zod";

import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";
import { isSameOrigin } from "@/server/request";

import { getContentDeletion, type ContentDeletion } from "./content-deletion.data";
import { isPermlink } from "./hive-identifiers";
import { getContentRenderer } from "./content-render";
import type { RenderVariant } from "./content-renderer";

const bodySchema = z.string().refine((body) => utf8Length(body) <= MAX_COMMENT_BODY_BYTES);
const variantSchema = z.enum(["post", "comment", "snap"]);

/**
 * A composer's preview: the body rendered by THE content renderer (the same sanitised HTML the
 * thread will show). The renderer runs on the server only (its libraries never reach the browser).
 * Same origin only; rate-limited per account, or per IP before login (the composer is usable
 * logged out up to the moment of posting). Pure CPU on at most MAX_COMMENT_BODY_BYTES; nothing stored.
 * Never throws: when the limit cannot be checked the answer is `unavailable`.
 * `variant` is the renderer's (a post's long-form layout, or a comment's).
 */
export async function previewBody(body: string, variant: RenderVariant = "comment"): Promise<ActionResult<{ html: string }>> {
  const parsed = bodySchema.safeParse(body);
  const kind = variantSchema.safeParse(variant);
  if (!parsed.success || !kind.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  try {
    if (!(await hitRequesterRateLimit("contentPreview")).allowed) return { success: false, error: "rate-limited" };
    const render = await getContentRenderer(kind.data);
    return { success: true, data: { html: render(parsed.data) } };
  } catch (error) {
    // The limit could not be checked (database down) or the renderer failed: the preview says so; the text is never logged.
    log.error(`previewBody failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

const log = createLogger("content.actions");

/**
 * Whether one of the session account's own posts or snaps can be deleted now (the delete dialog
 * asks before it offers the button), fresh from the chain; and the thread root its delete names.
 * Only the session's own content: the account never comes from the browser.
 */
export async function checkDeletion(permlink: string): Promise<ActionResult<ContentDeletion>> {
  if (typeof permlink !== "string" || !isPermlink(permlink)) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  const { account } = auth.session;
  if (!(await hitRateLimit("contentDeletionCheck", `account:${account}`)).allowed) return { success: false, error: "rate-limited" };
  try {
    const deletion = await getContentDeletion(account, permlink);
    return deletion ? { success: true, data: deletion } : { success: false, error: "not-found" };
  } catch (error) {
    log.error(`checkDeletion failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

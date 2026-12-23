"use server";

import { z } from "zod";

import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";

import { getContentRenderer } from "./content-render";

const bodySchema = z.string().refine((body) => utf8Length(body) <= MAX_COMMENT_BODY_BYTES);

/**
 * A composer's preview: the body rendered by THE content renderer (the same sanitised HTML the
 * thread will show), for the logged-in author only. The composer's own text is untrusted like any
 * Hive body. The renderer runs on the server only (its libraries never reach the browser).
 */
export async function previewBody(body: string): Promise<ActionResult<{ html: string }>> {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!(await hitRateLimit("contentPreview", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
  const render = await getContentRenderer("comment");
  return { success: true, data: { html: render(parsed.data) } };
}

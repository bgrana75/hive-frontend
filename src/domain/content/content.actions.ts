"use server";

import { z } from "zod";

import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import type { ActionResult } from "@/domain/session/session";
import { isSameOrigin } from "@/server/request";

import { getContentRenderer } from "./content-render";
import type { RenderVariant } from "./content-renderer";

const bodySchema = z.string().refine((body) => utf8Length(body) <= MAX_COMMENT_BODY_BYTES);
const variantSchema = z.enum(["post", "comment"]);

/**
 * A composer's preview: the body rendered by THE content renderer (the same sanitised HTML the
 * thread will show). The renderer runs on the server only (its libraries never reach the browser).
 * Same origin only; rate-limited per account, or per IP before login (the composer is usable
 * logged out up to the moment of posting). Pure CPU on at most MAX_COMMENT_BODY_BYTES; nothing stored.
 * `variant` is the renderer's (a post's long-form layout, or a comment's).
 */
export async function previewBody(body: string, variant: RenderVariant = "comment"): Promise<ActionResult<{ html: string }>> {
  const parsed = bodySchema.safeParse(body);
  const kind = variantSchema.safeParse(variant);
  if (!parsed.success || !kind.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  if (!(await hitRequesterRateLimit("contentPreview")).allowed) return { success: false, error: "rate-limited" };
  const render = await getContentRenderer(kind.data);
  return { success: true, data: { html: render(parsed.data) } };
}

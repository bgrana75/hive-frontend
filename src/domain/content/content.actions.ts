"use server";

import { z } from "zod";

import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { getSession } from "@/domain/session/session.data";
import { clientIp, isSameOrigin } from "@/server/request";

import { getContentRenderer } from "./content-render";

const bodySchema = z.string().refine((body) => utf8Length(body) <= MAX_COMMENT_BODY_BYTES);

/**
 * A composer's preview: the body rendered by THE content renderer (the same sanitised HTML the
 * thread will show). The renderer runs on the server only (its libraries never reach the browser).
 * Same origin only; rate-limited per account, or per IP before login (the composer is usable
 * logged out up to the moment of posting). Pure CPU on at most MAX_COMMENT_BODY_BYTES; nothing stored.
 */
export async function previewBody(body: string): Promise<ActionResult<{ html: string }>> {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return { success: false, error: "invalid-input" };
  if (!(await isSameOrigin())) return { success: false, error: "forbidden-origin" };
  const session = await getSession();
  const subject = session ? `account:${session.account}` : `ip:${await clientIp()}`;
  if (!(await hitRateLimit("contentPreview", subject)).allowed) return { success: false, error: "rate-limited" };
  const render = await getContentRenderer("comment");
  return { success: true, data: { html: render(parsed.data) } };
}

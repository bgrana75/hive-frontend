import { z } from "zod";

import { isAccountName, isPermlink } from "@/domain/content/hive-identifiers";

/**
 * After a post is sent: how the author's browser knows it is on chain, and what it shows until
 * then. Pure; the browser keeps the just-sent post (`PendingPost`) for its own view, and asks the
 * server (`checkPostPublished`) until HafSQL has a post with the same title and body. Nobody else
 * ever sees a pending post; it is the author's own optimistic view, like a pending comment.
 */

/** How often the browser asks whether the post is on chain. A block is 3 s; HafSQL trails it by a few. */
export const PUBLISH_POLL_MS = 3_000;
/** After this long without the post on chain, the view says it is taking longer than usual. */
export const PUBLISH_SLOW_AFTER_MS = 60_000;
/** A pending post older than this is forgotten (it was published or it failed long ago). */
export const PENDING_POST_MAX_AGE_MS = 15 * 60_000;

/**
 * The fingerprint of what was sent: SHA-256 (hex) of the trimmed title and the body. The server
 * compares it with the post HafSQL holds, so an edit counts as published only once the new text
 * is there. Web Crypto: the same function in the browser and on the server.
 */
export async function postDigest(title: string, body: string): Promise<string> {
  const data = new TextEncoder().encode(`${title.trim()}\n${body}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const postDigestSchema = z.string().regex(/^[0-9a-f]{64}$/);

/** The just-sent post as its author's browser keeps it (sessionStorage), keyed by its URL. */
export const pendingPostSchema = z.object({
  mode: z.enum(["create", "edit"]),
  author: z.string().refine(isAccountName),
  permlink: z.string().refine(isPermlink),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  community: z.object({ name: z.string(), title: z.string() }).nullable(),
  digest: postDigestSchema,
  /** When it was sent (ms since the epoch). */
  sentAt: z.number(),
});
export type PendingPost = z.infer<typeof pendingPostSchema>;

/** Whether a pending post is still worth showing at `now`. */
export const isPendingPostFresh = (pending: Pick<PendingPost, "sentAt">, now: number) => now - pending.sentAt <= PENDING_POST_MAX_AGE_MS;

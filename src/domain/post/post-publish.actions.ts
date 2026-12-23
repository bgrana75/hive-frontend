"use server";

import { isPermlink } from "@/domain/content/hive-identifiers";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import type { ActionResult } from "@/domain/session/session";
import { authorizeAction } from "@/domain/session/session.data";
import { createLogger } from "@/server/logger";

import { postDigestSchema } from "./post-publish";
import { syncPublishedPost } from "./post-publish.data";

const log = createLogger("post-publish.actions");

/**
 * Whether the session account's post `permlink` is on chain with the title and body it sent
 * (`digest`, post-publish.ts). Asked every few seconds by the author's pending view; once true,
 * the post's page shows the real post. Only the author's own posts; rate-limited per account.
 */
export async function checkPostPublished(permlink: string, digest: string): Promise<ActionResult<{ published: boolean }>> {
  if (typeof permlink !== "string" || !isPermlink(permlink) || !postDigestSchema.safeParse(digest).success) {
    return { success: false, error: "invalid-input" };
  }
  const auth = await authorizeAction();
  if (!auth.ok) return { success: false, error: auth.error };
  try {
    if (!(await hitRateLimit("postPublishCheck", `account:${auth.session.account}`)).allowed) return { success: false, error: "rate-limited" };
    return { success: true, data: { published: await syncPublishedPost(auth.session.account, permlink, digest) } };
  } catch (error) {
    log.error(`checkPostPublished failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { success: false, error: "unavailable" };
  }
}

import "server-only";

import { getSession } from "@/domain/session/session.data";
import { clientIp } from "@/server/request";

import { hitRateLimit, type RateLimitResult } from "./rate-limit.data";
import type { RateLimitBucket } from "./rate-limit";

/**
 * Counts one hit for whoever makes the current request: the logged-in account, or the client IP
 * before login. The one copy of that rule for public reads anyone may make (searches, previews).
 */
export async function hitRequesterRateLimit(bucket: RateLimitBucket): Promise<RateLimitResult> {
  const session = await getSession();
  return hitRateLimit(bucket, session ? `account:${session.account}` : `ip:${await clientIp()}`);
}

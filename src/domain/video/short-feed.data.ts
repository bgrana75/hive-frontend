import "server-only";

import { connection } from "next/server";

import { affinityOf } from "@/domain/feed/for-you";
import { viewerFacts } from "@/domain/feed/for-you.data";
import { getSession } from "@/domain/session/session.data";

import type { ShortsFeedResult } from "./short";
import { decodeShortsCursor, getPublicShortsPage, getShortCandidates, rankedShortsPage } from "./short.data";

/**
 * The Shorts feed for whoever is asking (rules: src/domain/feed/shorts.ts). Logged out: the public
 * ranking, whose pages are cached for everyone (`getPublicShortsPage`). Logged in: the same
 * candidates ranked for the reader (their interest profile and follows, what they already watched,
 * their mutes and followed mute lists; `viewerFacts`, shared with For you), per request and never
 * cached: the session is read here and the page goes straight to the page or the Load-more action.
 * With personalisation off, the reader's mutes and own shorts still apply, the profile does not.
 */
export async function getShortsFeed(cursor: string | null): Promise<ShortsFeedResult> {
  await connection();
  const after = decodeShortsCursor(cursor);
  const session = await getSession();
  if (!session) {
    const result = await getPublicShortsPage(after);
    return result ? { status: "ok", page: result.page, personal: false, degraded: result.degraded } : { status: "unavailable" };
  }
  const asOf = after ? new Date(after.asOf) : new Date();
  const [candidates, facts] = await Promise.all([getShortCandidates(), viewerFacts(session.account, asOf)]);
  if (!candidates) return { status: "unavailable" };
  const reader = { affinity: affinityOf(facts.profile), seen: facts.seen, viewer: facts.viewer };
  return { status: "ok", page: await rankedShortsPage(candidates, reader, after), personal: facts.personalise, degraded: candidates.degraded };
}

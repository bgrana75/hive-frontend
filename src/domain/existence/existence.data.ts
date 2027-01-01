import "server-only";

import { isCommunityMirrored } from "@/domain/community/community.data";
import { chainContentPresence, isMirroredAuthor, mirroredContentState } from "@/domain/content/content.data";
import { accountPresence } from "@/domain/user/user.data";
import { isDbConfigured } from "@/server/db";
import { withExistenceCheck } from "@/server/request-access";
import { singleton } from "@/server/singleton";

import { createExistenceMemo, targetKey, type ExistenceLookup, type RouteTarget } from "./existence";

/**
 * Does a URL's target exist (src/domain/existence/existence.ts has the rules)? The data half, for
 * the proxy. Fast answers first (our mirror, a millisecond), then the chain through the entities'
 * own readers, which say "missing" only when HafSQL and the Hive API both do not have it. Answers
 * are remembered in the process (EXISTENCE): a page that exists pays for a lookup once.
 *
 * `null` means "cannot tell" (only one source could answer): the proxy then lets the request through
 * and the page decides in the stream. `unavailable` means no source could answer now (HafSQL may
 * not or cannot, and the Hive API refused or failed): the proxy answers an anonymous page load 503.
 * The chain reads run with the existence checks' share of the Hive API budget. Never throws.
 */

const memo = singleton("existence-memo", () => createExistenceMemo());

/** Lookups already running, so concurrent requests for one target share it. */
const running = singleton("existence-running", () => new Map<string, Promise<ExistenceLookup | null>>());

export function targetExists(target: RouteTarget, now: number = Date.now()): Promise<ExistenceLookup | null> {
  const key = targetKey(target);
  const known = memo.get(key, now);
  if (known) return Promise.resolve(known);
  const pending = running.get(key);
  if (pending) return pending;
  const lookup = withExistenceCheck(() => look(target))
    .catch(() => null)
    .then((answer) => {
      if (answer && answer !== "unavailable") memo.set(key, target.kind, answer, Date.now());
      return answer;
    })
    .finally(() => running.delete(key));
  running.set(key, lookup);
  return lookup;
}

async function look(target: RouteTarget): Promise<ExistenceLookup | null> {
  switch (target.kind) {
    case "community": {
      // The community page reads the mirror only; a community it does not hold is its 404.
      if (!isDbConfigured()) return null;
      return (await isCommunityMirrored(target.name)) ? "exists" : "missing";
    }
    case "post": {
      if (isDbConfigured() && (await mirroredContentState(target.author, target.permlink)) === "live") return "exists";
      const chain = await chainContentPresence(target.author, target.permlink);
      if (chain === "live") return "exists";
      if (chain === "unavailable") return "unavailable";
      return chain === "deleted" || chain === "missing" ? "missing" : null;
    }
    case "account": {
      if (isDbConfigured() && (await isMirroredAuthor(target.name))) return "exists";
      const presence = await accountPresence(target.name);
      return presence === "unknown" ? null : presence;
    }
    case "topic":
      return "exists";
  }
}

/** Drops what the process remembers about `target` (its author just deleted it), so the next page load looks again. */
export function forgetExistence(target: RouteTarget): void {
  memo.forget(targetKey(target));
}

/** What the mirror said of a target, remembered like the lookups (held: "exists", not held: "missing"). */
const mirrorMemo = singleton("mirror-memo", () => createExistenceMemo());

/**
 * Whether our mirror holds the page of a post or an account (docs/HAFSQL_NOTES.md §20): `live`,
 * `deleted` (a post the mirror knows was deleted: its 404), or `absent` (the reader's browser reads
 * it: the shell). Our database only, never the chain; remembered in the process; `absent` when the
 * database is not configured or fails.
 */
export async function mirrorHolds(target: Extract<RouteTarget, { kind: "post" | "account" }>, now: number = Date.now()): Promise<"live" | "deleted" | "absent"> {
  const key = targetKey(target);
  const known = mirrorMemo.get(key, now);
  if (known) return known === "exists" ? "live" : "absent";
  if (!isDbConfigured()) return "absent";
  try {
    const state = target.kind === "post" ? await mirroredContentState(target.author, target.permlink) : (await isMirroredAuthor(target.name)) ? "live" : null;
    if (state === "deleted") return "deleted";
    mirrorMemo.set(key, target.kind, state === "live" ? "exists" : "missing", Date.now());
    return state === "live" ? "live" : "absent";
  } catch {
    return "absent";
  }
}

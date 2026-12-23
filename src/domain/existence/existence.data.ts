import "server-only";

import { isCommunityMirrored } from "@/domain/community/community.data";
import { chainContentPresence, isMirroredAuthor, mirroredContentState } from "@/domain/content/content.data";
import { accountPresence } from "@/domain/user/user.data";
import { isDbConfigured } from "@/server/db";
import { singleton } from "@/server/singleton";

import { createExistenceMemo, targetKey, type Existence, type RouteTarget } from "./existence";

/**
 * Does a URL's target exist (src/domain/existence/existence.ts has the rules)? The data half, for
 * the proxy. Fast answers first (our mirror, a millisecond), then the chain through the entities'
 * own readers, which say "missing" only when HafSQL and the Hive API both do not have it. Answers
 * are remembered in the process (EXISTENCE): a page that exists pays for a lookup once.
 *
 * `null` means "cannot tell" (a source failed, or only one could answer): the proxy then lets the
 * request through and the page decides in the stream. Never throws.
 */

const memo = singleton("existence-memo", () => createExistenceMemo());

/** Lookups already running, so concurrent requests for one target share it. */
const running = singleton("existence-running", () => new Map<string, Promise<Existence | null>>());

export function targetExists(target: RouteTarget, now: number = Date.now()): Promise<Existence | null> {
  const key = targetKey(target);
  const known = memo.get(key, now);
  if (known) return Promise.resolve(known);
  const pending = running.get(key);
  if (pending) return pending;
  const lookup = look(target)
    .catch(() => null)
    .then((answer) => {
      if (answer) memo.set(key, target.kind, answer, Date.now());
      return answer;
    })
    .finally(() => running.delete(key));
  running.set(key, lookup);
  return lookup;
}

async function look(target: RouteTarget): Promise<Existence | null> {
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

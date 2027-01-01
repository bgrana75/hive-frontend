import "server-only";

import { crossPostPermlink } from "@/config/cross-post";
import { chainContentPresence } from "@/domain/content/content.data";
import { getPostPage } from "@/domain/post/post.data";
import { hafsql } from "@/server/hafsql";
import { createLogger } from "@/server/logger";

import { crossPostProblem, type CrossPostInput, type CrossPostOriginalFacts, type CrossPostProblem, type CrossPostTargetFacts } from "./cross-post";

/**
 * The cross-post checks against the chain (src/domain/cross-post/cross-post.ts has the rule). The
 * dialog asks them before the wallet or the server signs (`checkCrossPost`, cross-post.actions.ts),
 * and the signing DAL asks them again right before the server signs: what they confirm is the only
 * way the signer accepts a cross-post's comment_options (SigningContext `crossPost`).
 */

const log = createLogger("cross-post");

/** The checked original, as the signer's context names it. */
export interface CheckedOriginal {
  author: string;
  permlink: string;
  title: string;
  community: string | null;
}

export type CrossPostCheck = { ok: true; original: CheckedOriginal } | { ok: false; problem: CrossPostProblem };

/**
 * What the post page knows of the original (mirror, else HafSQL by key, cached 2 minutes): null when
 * it does not exist; not a root post when the URL is a reply (the page focuses it) or a snap (no post
 * page); a cross-post when the page resolved it to its original (`post.crossPost`). Throws when both sources fail.
 */
async function originalFacts({ author, permlink }: CrossPostInput): Promise<CrossPostOriginalFacts | null> {
  const page = await getPostPage(author, permlink);
  if (!page) return null;
  const { post } = page;
  return {
    isRoot: page.focus === null,
    hidden: post.visibility.hidden,
    isCrossPost: post.crossPost !== undefined,
    community: post.community?.name ?? null,
    title: post.title,
  };
}

/**
 * The target community's type and the account's role there, from hivemind, in one query through
 * unique indexes (hive_communities by name, hive_accounts by name, hive_roles by (community_id,
 * account_id); ~0.2 s round trip, 2026-12-25). Null when there is no such community.
 */
const TARGET_SQL = `SELECT hc.type_id, hr.role_id
  FROM hivemind_app.hive_communities hc
  LEFT JOIN hivemind_app.hive_accounts ha ON ha.name = $2
  LEFT JOIN hivemind_app.hive_roles hr ON hr.community_id = hc.id AND hr.account_id = ha.id
  WHERE hc.name = $1`;
const TARGET_TIMEOUT_MS = 3_000;

async function targetFacts(community: string, account: string): Promise<CrossPostTargetFacts | null> {
  const [row] = await hafsql.query<{ type_id: number; role_id: number | null }>(TARGET_SQL, [community, account], { timeoutMs: TARGET_TIMEOUT_MS, maxAttempts: 2 });
  return row ? { type: row.type_id, role: row.role_id } : null;
}

/** Whether the cross-post's derived permlink is on chain already (a deleted one may be written again). */
async function crossPostExists(account: string, input: CrossPostInput): Promise<boolean | "unknown"> {
  const presence = await chainContentPresence(account, crossPostPermlink(input.permlink, input.community));
  return presence === "unknown" || presence === "unavailable" ? "unknown" : presence === "live";
}

/**
 * Whether `account` may cross-post `input` now (`crossPostProblem`), from fresh reads of the original,
 * the target community and the derived permlink, in parallel. Never throws: a read that fails is
 * "unavailable".
 */
export async function checkCrossPostFor(account: string, input: CrossPostInput): Promise<CrossPostCheck> {
  try {
    const [original, target, exists] = await Promise.all([
      originalFacts(input),
      targetFacts(input.community, account),
      crossPostExists(account, input),
    ]);
    const problem = crossPostProblem(input, original, target, exists);
    if (problem !== null || original === null) return { ok: false, problem: problem ?? "not-found" };
    return { ok: true, original: { author: input.author, permlink: input.permlink, title: original.title, community: original.community } };
  } catch (error) {
    log.error(`check failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, problem: "unavailable" };
  }
}

import "server-only";

import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import type { PostingAuthority } from "@/domain/session/challenge";
import { hiveRpc } from "@/server/hive-rpc";

/**
 * The users DAL. So far only what login needs: an account's current posting authority, read fresh
 * from a Hive API node (never cached: a key change or a revoked authority must apply at once).
 */

const authoritySchema = z.object({
  weight_threshold: z.number().int().nonnegative(),
  account_auths: z.array(z.tuple([z.string(), z.number().int()])),
  key_auths: z.array(z.tuple([z.string(), z.number().int()])),
});

const accountsSchema = z.array(z.object({ name: z.string(), posting: authoritySchema }));

/** The account's posting authority, or null when there is no such account. Throws when no node answers. */
export async function getPostingAuthority(account: string): Promise<PostingAuthority | null> {
  if (!isAccountName(account)) return null;
  const [found] = await hiveRpc.call("condenser_api.get_accounts", [[account]], accountsSchema, { timeoutMs: 6_000 });
  if (!found || found.name !== account) return null;
  return {
    weightThreshold: found.posting.weight_threshold,
    keyAuths: found.posting.key_auths,
    accountAuths: found.posting.account_auths,
  };
}

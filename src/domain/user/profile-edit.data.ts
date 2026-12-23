import "server-only";

import { revalidateTag, updateTag } from "next/cache";
import { z } from "zod";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { hafsql } from "@/server/hafsql";
import { hiveRpc } from "@/server/hive-rpc";

import { parsePostingMetadata, profileFieldsOf, profileMetadataDigest, type EditableProfile } from "./profile-edit";
import { userTag } from "./user.data";

/**
 * The profile editor's reads (src/domain/user/profile-edit.ts has the rules): the account's current
 * metadata fresh from a Hive API node (never cached: an update must merge into what the chain has
 * now), and the check that Hive's database (hivemind, which the profile header reads) has the
 * update, which then expires the cached header. Server Actions only for `syncUpdatedProfile` and
 * `invalidateUserProfile` (they expire caches).
 */

const accountsSchema = z.array(z.object({ name: z.string(), posting_json_metadata: z.string(), json_metadata: z.string() }));
const RPC_OPTIONS = { timeoutMs: 6_000 } as const;

/**
 * What the edit form starts from, read from the chain right now, or null when there is no such
 * account. Throws when no node answers.
 */
export async function getEditableProfile(account: string): Promise<EditableProfile | null> {
  if (!isAccountName(account)) return null;
  const [found] = await hiveRpc.call("condenser_api.get_accounts", [[account]], accountsSchema, RPC_OPTIONS);
  if (!found || found.name !== account) return null;
  const base = found.posting_json_metadata;
  return {
    account,
    fields: profileFieldsOf(base, found.json_metadata),
    base,
    baseValid: parsePostingMetadata(base) !== null,
  };
}

/** Expires the account's cached profile (header, lists that show it, people search). */
export function invalidateUserProfile(account: string): void {
  updateTag(userTag(account));
  revalidateTag("people", "max");
}

/**
 * Whether hivemind already has the profile update whose written metadata hashes to `digest`; when
 * it does, the cached profile is expired so the next render shows it. One lookup by unique name.
 */
export async function syncUpdatedProfile(account: string, digest: string): Promise<boolean> {
  const [row] = await hafsql.query<{ posting_json_metadata: string | null }>(
    `SELECT v.posting_json_metadata FROM hivemind_app.hive_accounts_view v WHERE v.name = $1`,
    [account],
    { timeoutMs: 5_000, maxAttempts: 1 },
  );
  if (!row?.posting_json_metadata || (await profileMetadataDigest(row.posting_json_metadata)) !== digest) return false;
  invalidateUserProfile(account);
  return true;
}

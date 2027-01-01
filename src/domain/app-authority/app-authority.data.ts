import "server-only";

import { cacheLife, cacheTag, updateTag } from "next/cache";

import { SITE } from "@/config/site";
import { REFUSED, refusable, unlessRefused, type Refused } from "@/domain/source/source.data";
import { getPostingAuthority } from "@/domain/user/user.data";

import { hasAppAuthority, planAuthorityChange, type AppAuthorityStatus, type AuthorityChange, type AuthorityPlan } from "./app-authority";

/**
 * The app account's posting authority over users' accounts, read from the chain.
 *
 * The status is cached briefly across requests (`'use cache'`, at most 60 s old) because every
 * request of a Google-linked user asks it to decide how the session signs. A grant, revoke or
 * unlink made here expires it at once (`invalidateAppAuthority`); a revoke made in another wallet
 * applies within the minute, and the chain itself refuses the server's signature from the moment
 * it is revoked (the signer then expires the entry too).
 */

const APP_AUTHORITY_CACHE_LIFE = { stale: 30, revalidate: 30, expire: 60 } as const;
const appAuthorityTag = (account: string) => `app-authority:${account}`;

/**
 * Whether the app account currently signs alone for `account` at posting level. Throws when no node
 * answers; `ReadRefusedError` when the Hive API refused the read now (callers treat both as unknown).
 */
export async function getAppAuthorityStatus(account: string): Promise<AppAuthorityStatus> {
  return unlessRefused("app-authority.status", await cachedAppAuthorityStatus(account));
}

async function cachedAppAuthorityStatus(account: string): Promise<AppAuthorityStatus | Refused> {
  "use cache";
  cacheLife(APP_AUTHORITY_CACHE_LIFE);
  cacheTag(appAuthorityTag(account));
  return refusable("app-authority.status", () => readAppAuthorityStatus(account), REFUSED);
}

async function readAppAuthorityStatus(account: string): Promise<AppAuthorityStatus> {
  const authority = await getPostingAuthority(account);
  return authority && hasAppAuthority(authority, SITE.appAccount) ? "granted" : "missing";
}

/** Drops the cached status of `account` (after a grant, revoke, unlink, or a refusal by the chain). Server Actions only. */
export function invalidateAppAuthority(account: string): void {
  updateTag(appAuthorityTag(account));
}

/**
 * The operation that grants or revokes the app account's authority over `account`, built from the
 * account's posting authority read fresh from the chain (never the cache: the update must preserve
 * the authority as it is now). Null when the account does not exist. Throws when no node answers.
 */
export async function planAppAuthorityChange(account: string, change: AuthorityChange): Promise<AuthorityPlan | null> {
  const authority = await getPostingAuthority(account);
  return authority ? planAuthorityChange(account, authority, SITE.appAccount, change) : null;
}

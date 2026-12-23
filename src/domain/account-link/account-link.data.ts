import "server-only";

import type { AuthorityState } from "@/domain/app-authority/app-authority";
import { getAppAuthorityStatus } from "@/domain/app-authority/app-authority.data";
import { getDb } from "@/server/db";

import type { LinkRefusal } from "./account-link";
import { normaliseEmail } from "./email";

/**
 * The account links DAL (docs/AUTH.md §7): Google identities and their one linked Hive account.
 * The rules are unique constraints in the database (account_link: primary key google_sub, unique
 * account, unique email_normalised); the checks here run first only to give each refusal its own
 * message, and a constraint violation in a race is explained by the same checks afterwards.
 *
 * Privacy: the email and the link are personal data. Nothing here is ever rendered for anyone but
 * the Google account's own user.
 */

/**
 * Records a verified Google sign-in: creates or refreshes the identity (`sub`, the email as Google
 * reports it now, its normalised form). Returns false when the email cannot be normalised.
 */
export async function recordGoogleSignIn({ sub, email }: { sub: string; email: string }): Promise<boolean> {
  const emailNormalised = normaliseEmail(email);
  if (!emailNormalised) return false;
  const now = new Date();
  await getDb().googleIdentity.upsert({
    where: { sub },
    create: { sub, email, emailNormalised, createdAt: now, lastSignInAt: now },
    update: { email, emailNormalised, lastSignInAt: now },
  });
  return true;
}

/** The first rule a new link from `sub` (with `emailNormalised`) to `account` would break, or null. */
async function linkConflict(sub: string, account: string | null, emailNormalised: string): Promise<LinkRefusal | null> {
  const db = getDb();
  const [own, byAccount, byEmail] = await Promise.all([
    db.accountLink.findUnique({ where: { googleSub: sub } }),
    account ? db.accountLink.findUnique({ where: { account } }) : null,
    db.accountLink.findUnique({ where: { emailNormalised } }),
  ]);
  if (own) return "google-already-linked";
  if (byEmail && byEmail.googleSub !== sub) return "email-alias-in-use";
  if (byAccount && byAccount.googleSub !== sub) return "account-linked-elsewhere";
  return null;
}

async function identityEmail(sub: string): Promise<string | null> {
  return (await getDb().googleIdentity.findUnique({ where: { sub } }))?.emailNormalised ?? null;
}

/**
 * Whether `sub` may start linking at all (before any proof): no link of its own, no alias of its
 * email linked elsewhere. Does not look at the Hive account (that is only checked after the proof).
 */
export async function canStartLink(sub: string): Promise<LinkRefusal | "unknown-identity" | null> {
  const email = await identityEmail(sub);
  if (!email) return "unknown-identity";
  return linkConflict(sub, null, email);
}

export type LinkResult = { ok: true } | { ok: false; error: LinkRefusal | "unknown-identity" };

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";

/**
 * Links `account` to the Google account `sub`. Call only after the user proved control of
 * `account` with a challenge bound to `sub` (purpose "link"). The database refuses a second link
 * for either side or for an alias of the email.
 */
export async function linkAccount(sub: string, account: string): Promise<LinkResult> {
  const emailNormalised = await identityEmail(sub);
  if (!emailNormalised) return { ok: false, error: "unknown-identity" };
  const conflict = await linkConflict(sub, account, emailNormalised);
  if (conflict) return { ok: false, error: conflict };
  try {
    await getDb().accountLink.create({ data: { googleSub: sub, account, emailNormalised } });
    return { ok: true };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return { ok: false, error: (await linkConflict(sub, account, emailNormalised)) ?? "google-already-linked" };
  }
}

/** Removes the link of `sub`. Returns the Hive account that was linked, or null. */
export async function unlinkAccount(sub: string): Promise<string | null> {
  const db = getDb();
  const link = await db.accountLink.findUnique({ where: { googleSub: sub } });
  if (!link) return null;
  await db.accountLink.deleteMany({ where: { googleSub: sub } });
  return link.account;
}

/**
 * The app account's authority over `account` as the UI shows it (settings, the Google steps,
 * Remove): read from the chain (briefly cached) whether or not server signing is on; "unknown" when
 * no node answers.
 */
export async function authorityForSettings(account: string): Promise<AuthorityState> {
  return getAppAuthorityStatus(account).catch(() => "unknown" as const);
}

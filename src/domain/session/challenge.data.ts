import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { cookies } from "next/headers";

import { isAccountName } from "@/domain/content/hive-identifiers";
import { getPostingAuthority } from "@/domain/user/user.data";
import { getDb } from "@/server/db";
import { recoverSigningKey } from "@/server/hive-crypto";
import { authDomain, SECURE_COOKIES } from "@/server/request";

import {
  checkPostingKey,
  CHALLENGE_TTL_MS,
  challengeMessage,
  hasSingleKeyPosting,
  type AuthPurpose,
} from "./challenge";

/**
 * Issuing and verifying the one-time challenge (docs/AUTH.md §3), for every purpose.
 *
 * - Issue: a random nonce and a random binding token. The token goes to the browser in a short-lived
 *   http-only, same-site=strict cookie; the database keeps only its SHA-256 as the challenge id. So a
 *   challenge can only be answered from the browser that asked for it.
 * - Verify: the challenge is consumed first (one atomic UPDATE: unused, unexpired, same purpose),
 *   so a signature is tried at most once per challenge. The signed text is rebuilt from our record,
 *   never taken from the client; the recovered key must alone satisfy the account's CURRENT
 *   on-chain posting authority (`checkPostingKey`).
 */

const COOKIE_NAME = SECURE_COOKIES ? "__Host-challenge" : "challenge";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const randomToken = () => randomBytes(32).toString("base64url");

export type IssueChallengeResult =
  | { ok: true; message: string; expiresAt: Date }
  | { ok: false; error: "invalid-account" | "account-not-found" | "unsupported-authority" };

/**
 * Creates a challenge for `account` and sets the binding cookie. Call from a Server Action.
 * `subject` binds it further (the link proof will pass the session's hash). Throws when the Hive
 * API is unreachable.
 */
export async function issueChallenge(
  purpose: AuthPurpose,
  account: string,
  { subject }: { subject?: string } = {},
): Promise<IssueChallengeResult> {
  if (!isAccountName(account)) return { ok: false, error: "invalid-account" };
  const authority = await getPostingAuthority(account);
  if (!authority) return { ok: false, error: "account-not-found" };
  if (!hasSingleKeyPosting(authority)) return { ok: false, error: "unsupported-authority" };

  const token = randomToken();
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
  const record = {
    id: hashToken(token),
    purpose,
    account,
    nonce: randomToken(),
    domain: await authDomain(),
    subject: subject ?? null,
    issuedAt,
    expiresAt,
  };
  const db = getDb();
  await db.authChallenge.deleteMany({ where: { expiresAt: { lt: new Date(issuedAt.getTime() - 3_600_000) } } });
  await db.authChallenge.create({ data: record });
  (await cookies()).set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: "strict",
    path: "/",
    maxAge: CHALLENGE_TTL_MS / 1000,
  });
  return { ok: true, message: challengeMessage(record), expiresAt };
}

export type VerifyChallengeError =
  /** No challenge cookie, or no challenge for it. */
  | "no-challenge"
  /** Issued for something else (a login signature offered as a link proof, say). */
  | "wrong-purpose"
  | "expired"
  /** Already answered once (replay). */
  | "used"
  /** Bound to another session or subject. */
  | "wrong-subject"
  /** Not a signature, or signed by a key that is not one of the account's posting keys. */
  | "bad-signature"
  /** The key is a posting key but too light on its own (multi-sig). */
  | "insufficient-weight"
  /** The account's authority changed so that no single key can sign (or the account is gone). */
  | "unsupported-authority";

export type VerifyChallengeResult =
  | { ok: true; account: string; publicKey: string }
  | { ok: false; error: VerifyChallengeError };

/**
 * Verifies `signature` against the challenge bound to this browser, for `purpose`. Consumes the
 * challenge whatever the outcome and clears the cookie. Call from a Server Action. Throws when the
 * Hive API is unreachable (the challenge is spent; the user starts again).
 */
export async function verifyChallenge(
  purpose: AuthPurpose,
  signature: string,
  { subject }: { subject?: string } = {},
): Promise<VerifyChallengeResult> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  store.delete(COOKIE_NAME);
  if (!token) return { ok: false, error: "no-challenge" };

  const db = getDb();
  const id = hashToken(token);
  const now = new Date();
  const { count } = await db.authChallenge.updateMany({
    where: { id, purpose, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  const record = await db.authChallenge.findUnique({ where: { id } });
  if (!record) return { ok: false, error: "no-challenge" };
  if (count !== 1) {
    if (record.purpose !== purpose) return { ok: false, error: "wrong-purpose" };
    if (record.usedAt !== null) return { ok: false, error: "used" };
    return { ok: false, error: "expired" };
  }
  if ((record.subject ?? undefined) !== subject) return { ok: false, error: "wrong-subject" };

  const message = challengeMessage({
    purpose,
    account: record.account,
    domain: record.domain,
    nonce: record.nonce,
    issuedAt: record.issuedAt,
    expiresAt: record.expiresAt,
  });
  const publicKey = recoverSigningKey(message, signature);
  if (!publicKey) return { ok: false, error: "bad-signature" };

  const authority = await getPostingAuthority(record.account);
  if (!authority) return { ok: false, error: "unsupported-authority" };
  const check = checkPostingKey(authority, publicKey);
  if (check === "not-a-posting-key") return { ok: false, error: "bad-signature" };
  if (check === "insufficient-weight") return { ok: false, error: "insufficient-weight" };
  return { ok: true, account: record.account, publicKey };
}

/**
 * The one-time challenge a wallet signs to prove control of a Hive account (docs/AUTH.md §3). Built
 * once and used for every proof: wallet login, and the proof that links a Hive account to a Google
 * sign-in (purpose "link", bound to that Google account as the challenge's subject).
 * Pure; the DAL (`challenge.data.ts`) stores, consumes and verifies challenges.
 */

/** What a signed challenge may be used for. A signature for one purpose is refused for another. */
export const AUTH_PURPOSES = ["login", "link"] as const;
export type AuthPurpose = (typeof AUTH_PURPOSES)[number];

/** A challenge must be signed within this time. */
export const CHALLENGE_TTL_MS = 5 * 60_000;

/** Everything the signed text contains. The server rebuilds it from its own record, never from the client. */
export interface ChallengeFields {
  purpose: AuthPurpose;
  account: string;
  domain: string;
  nonce: string;
  issuedAt: Date;
  expiresAt: Date;
}

/** The first line, saying in plain words what signing does. */
const PURPOSE_LINE: Record<AuthPurpose, (domain: string, account: string) => string> = {
  login: (domain, account) => `${domain} asks you to log in as @${account}.`,
  link: (domain, account) => `${domain} asks you to link @${account} to your Google sign-in.`,
};

/**
 * The exact text the wallet signs (SHA-256 of its UTF-8 bytes). Human-readable, because Keychain and
 * HiveAuth show it to the user, and carrying everything that scopes the signature: the domain (a
 * signature made for another site does not match ours), the account, the purpose, a random nonce
 * (one use) and the expiry. English on purpose: it is a protocol string, the same for every user.
 */
export function challengeMessage({ purpose, account, domain, nonce, issuedAt, expiresAt }: ChallengeFields): string {
  return [
    PURPOSE_LINE[purpose](domain, account),
    "",
    "Signing this proves you control the account. It does not give access to your keys or funds.",
    "",
    `Domain: ${domain}`,
    `Account: ${account}`,
    `Purpose: ${purpose}`,
    `Nonce: ${nonce}`,
    `Issued: ${issuedAt.toISOString()}`,
    `Expires: ${expiresAt.toISOString()}`,
  ].join("\n");
}

/** An account's posting authority as the chain reports it. Weights and threshold are integers. */
export interface PostingAuthority {
  weightThreshold: number;
  keyAuths: readonly (readonly [key: string, weight: number])[];
  accountAuths: readonly (readonly [account: string, weight: number])[];
}

/**
 * Whether one key alone satisfies the posting authority (weight ≥ threshold). Only such accounts
 * can prove control with a single wallet signature. Accounts whose posting authority needs several
 * keys (multi-sig) or is satisfied only through another account (account auths) are refused: a
 * signature from a delegated account's key must never log someone in as the delegator, and a
 * partial multi-sig signature proves nothing on its own.
 */
export function hasSingleKeyPosting(authority: PostingAuthority): boolean {
  return authority.keyAuths.some(([, weight]) => weight >= authority.weightThreshold);
}

export type AuthorityCheck =
  /** The key alone satisfies the posting authority. */
  | "ok"
  /** The key is in the authority but too light on its own (multi-sig). */
  | "insufficient-weight"
  /** The key is not one of the account's posting keys (wrong key, wrong account, tampered text). */
  | "not-a-posting-key";

/** Checks a recovered public key against an account's posting authority. Account auths never count. */
export function checkPostingKey(authority: PostingAuthority, publicKey: string): AuthorityCheck {
  const entry = authority.keyAuths.find(([key]) => key === publicKey);
  if (!entry) return "not-a-posting-key";
  return entry[1] >= authority.weightThreshold ? "ok" : "insufficient-weight";
}

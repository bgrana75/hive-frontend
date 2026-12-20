import { toUserRef, type UserRef } from "@/domain/user/user";

/**
 * Sessions (docs/AUTH.md): who is logged in, how they proved it, and how their on-chain actions are
 * signed. Pure; runs on the server and in the browser. The DAL is `session.data.ts`, the one-time
 * challenge a wallet signs is `challenge.ts` / `challenge.data.ts`.
 */

/** Wallets a user can log in and sign with (src/chain registers exactly these with Aioha). */
export const WALLET_PROVIDERS = ["keychain", "hiveauth", "peakvault", "ledger"] as const;
export type WalletProvider = (typeof WALLET_PROVIDERS)[number];

export const isWalletProvider = (value: unknown): value is WalletProvider =>
  typeof value === "string" && (WALLET_PROVIDERS as readonly string[]).includes(value);

/** How the user proved who they are. "google" joins with Google sign-in (docs/AUTH.md §2). */
export type SessionMethod = "wallet";
/**
 * How on-chain actions are signed: in the user's wallet every time, or (later, for users who granted
 * the app account posting authority) by our server. The broadcast gateway hides the difference.
 */
export type SigningMode = "wallet" | "server";

/** What every component and action receives about the logged-in user. Plain, serialisable, minimal. */
export interface Session {
  account: string;
  user: UserRef;
  method: SessionMethod;
  signing: SigningMode;
  /** The wallet used to log in; null for logins without one (Google, later). */
  provider: WalletProvider | null;
}

/** The fields of a stored session the mapper needs. */
export interface SessionRecord {
  account: string;
  method: string;
  signing: string;
  provider: string | null;
}

/**
 * The ONE place a stored session becomes a Session DTO. Unknown method or signing values (a row
 * written by newer code) are read conservatively: wallet login, wallet signing.
 */
export function toSession(record: SessionRecord): Session {
  return {
    account: record.account,
    user: toUserRef(record.account),
    method: "wallet",
    signing: record.signing === "server" ? "server" : "wallet",
    provider: isWalletProvider(record.provider) ? record.provider : null,
  };
}

/** A session lives this long after its last rotation, up to SESSION_MAX_AGE_MS after login. */
export const SESSION_TTL_MS = 30 * 86_400_000;
/** Hard limit from login: after this the user logs in again, however active. */
export const SESSION_MAX_AGE_MS = 90 * 86_400_000;
/** A session's token is replaced when it is older than this and the user does something. */
export const SESSION_ROTATE_AFTER_MS = 86_400_000;
/** After a rotation the previous token keeps working this long (requests already in flight). */
export const SESSION_ROTATION_GRACE_MS = 60_000;

/** When a session rotated at `now` expires: TTL from now, never past the max age from login. */
export function sessionExpiry(createdAt: Date, now: Date): Date {
  return new Date(Math.min(now.getTime() + SESSION_TTL_MS, createdAt.getTime() + SESSION_MAX_AGE_MS));
}

export const isRotationDue = (rotatedAt: Date, now: Date) =>
  now.getTime() - rotatedAt.getTime() >= SESSION_ROTATE_AFTER_MS;

/**
 * The session cookie's name: `__Host-session` where cookies are Secure (production; the prefix makes
 * browsers refuse it without Secure, path / and no Domain), `session` in development over http.
 * proxy.ts checks for either, optimistically.
 */
export const SESSION_COOKIE = { secure: "__Host-session", insecure: "session" } as const;

/** What a user types as their account ("@Alice ", "alice") as an account name candidate. */
export const normaliseAccountInput = (input: string) => input.trim().replace(/^@/, "").toLowerCase();

/** What a Server Action returns (CLAUDE.md §7). `error` is a stable code the UI maps to a message. */
export type ActionResult<T = undefined> = { success: true; data: T; error?: undefined } | { success: false; error: string; data?: undefined };

import type { AuthorityState } from "@/domain/app-authority/app-authority";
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

/** How the user proved who they are: a signed wallet challenge, or Google sign-in (docs/AUTH.md §2). */
export const SESSION_METHODS = ["wallet", "google"] as const;
export type SessionMethod = (typeof SESSION_METHODS)[number];
/**
 * How on-chain actions are signed: in the user's wallet every time, or by our server (Google-linked
 * users who granted the app account posting authority). The broadcast switch in src/chain
 * (`submitPosting`) hides the difference from every component.
 */
export type SigningMode = "wallet" | "server";

/**
 * Why a session signs the way it does, in words the settings page shows:
 * - `server`: our server signs posting-level actions;
 * - `wallet-login`: logged in with a wallet, which signs everything (server signing is offered to
 *   Google-linked users only);
 * - `no-authority`: Google-linked, but the app account has no posting authority over the account;
 * - `switched-off`: server signing is switched off or not configured on this site right now;
 * - `unknown`: the chain could not be asked just now; the wallet signs until it can.
 */
export type SigningState = "server" | "wallet-login" | "no-authority" | "switched-off" | "unknown";

/** What every component and action receives about the logged-in user. Plain, serialisable, minimal. */
export interface Session {
  account: string;
  user: UserRef;
  method: SessionMethod;
  signing: SigningMode;
  signingState: SigningState;
  /** The wallet used to log in; null for Google sessions. */
  provider: WalletProvider | null;
  /**
   * An account the app created and still holds the keys of (docs/AUTH.md §10): every social action
   * works through the server signer, but money actions need the user to claim their keys first.
   */
  custodial: boolean;
}

/**
 * The Google side of a signed-in browser, for its own user only (the email is personal data: never
 * rendered for anyone else, never public). A Google sign-in without a linked Hive account is a
 * valid but limited state: `Viewer.session` is null and nothing can be done on chain.
 */
export interface GoogleSignIn {
  email: string;
  /** The linked Hive account, or null ("link your Hive account to continue"). */
  account: string | null;
  /**
   * Whether the app account is in the linked account's posting authority on chain (null when not
   * linked). Read whether or not server signing is on: it decides whether Remove is offered.
   */
  authority: AuthorityState | null;
}

/** Who is using this browser: the Hive session (null when none), and the Google sign-in if any. */
export interface Viewer {
  session: Session | null;
  google: GoogleSignIn | null;
  /** Whether this site offers Google sign-in (configured), so the login panel shows the button. */
  googleOffered: boolean;
  /** Whether this site creates Hive accounts for Google users without one (docs/AUTH.md §10), so the guided steps offer it. */
  creationOffered: boolean;
  /** Whether this site takes video uploads to 3Speak (docs/AUTH.md §9 "Video uploads"), so the composers offer the Video tool. */
  videoUploadOffered: boolean;
}

export const NO_VIEWER: Viewer = { session: null, google: null, googleOffered: false, creationOffered: false, videoUploadOffered: false };

/** The fields of a stored session the mapper needs, with the account already resolved. */
export interface SessionRecord {
  account: string;
  method: string;
  provider: string | null;
  /** Whether the account is held in custody (Google sessions only). */
  custodial?: boolean;
}

/**
 * The ONE place a stored session becomes a Session DTO. `signing` is decided per request
 * (`decideSigning`), not stored. Unknown method values (a row written by newer code) are read
 * conservatively as wallet login.
 */
export function toSession(record: SessionRecord, signing: { signing: SigningMode; signingState: SigningState }): Session {
  const method: SessionMethod = record.method === "google" ? "google" : "wallet";
  return {
    account: record.account,
    user: toUserRef(record.account),
    method,
    ...signing,
    provider: method === "wallet" && isWalletProvider(record.provider) ? record.provider : null,
    custodial: method === "google" && record.custodial === true,
  };
}

/** The facts that decide how a session signs. */
export interface SigningFacts {
  method: SessionMethod;
  /** A Google session with a linked Hive account. */
  linked: boolean;
  /** Whether the app account signs alone for the account; "unknown" when the chain could not be asked. */
  authority: "granted" | "missing" | "unknown";
  /** Kill switch off AND the app account's key configured and valid. */
  signerReady: boolean;
}

/**
 * The ONE rule for a session's signing mode (docs/AUTH.md §9): the server signs only for a
 * Google-linked session, with the app account's authority on chain, the kill switch off and the
 * key configured. Anything else signs in the wallet, with the reason the user is shown.
 *
 * When the chain could not be asked ("unknown"), a Google-linked session still goes to the server
 * (owner's rule: a user who granted authority is never sent to their wallet). The signer checks
 * the authority again before signing and answers `authority-missing` if it is not there.
 */
export function decideSigning({ method, linked, authority, signerReady }: SigningFacts): { signing: SigningMode; signingState: SigningState } {
  if (method !== "google" || !linked) return { signing: "wallet", signingState: "wallet-login" };
  if (!signerReady) return { signing: "wallet", signingState: "switched-off" };
  if (authority === "unknown") return { signing: "server", signingState: "unknown" };
  if (authority === "missing") return { signing: "wallet", signingState: "no-authority" };
  return { signing: "server", signingState: "server" };
}

/** Linking, unlinking and granting need a Google sign-in at most this old (re-authentication). */
export const GOOGLE_REAUTH_WINDOW_MS = 10 * 60_000;

export const isRecentSignIn = (signedInAt: Date, now: Date) => now.getTime() - signedInAt.getTime() <= GOOGLE_REAUTH_WINDOW_MS;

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

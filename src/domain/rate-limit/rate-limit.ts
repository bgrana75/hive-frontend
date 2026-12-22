/**
 * The one rate limiter's policies and window maths (fixed windows). Pure; the counter lives in our
 * database (`rate-limit.data.ts`), so limits hold across restarts and across server processes.
 */

export interface RateLimitPolicy {
  /** Requests allowed per window. */
  limit: number;
  windowMs: number;
}

/** Every limit in the app, in one place. Keys are "<bucket>:<subject>". */
export const RATE_LIMITS = {
  /** Login challenges per IP address. */
  loginChallengeIp: { limit: 20, windowMs: 10 * 60_000 },
  /** Login challenges per Hive account (someone typing another person's name). */
  loginChallengeAccount: { limit: 10, windowMs: 10 * 60_000 },
  /** Signature submissions per IP address. */
  loginAttemptIp: { limit: 30, windowMs: 10 * 60_000 },
  /** Like records per logged-in account. A real user taps far fewer. */
  likeRecord: { limit: 120, windowMs: 60_000 },
  /** Viewer like-state reads per logged-in account (one per feed page or thread). */
  likeState: { limit: 240, windowMs: 60_000 },
  /** Transactions the server signs per account (a like batch is one). A real user taps far fewer. */
  serverSignAccount: { limit: 30, windowMs: 60_000 },
  /** Transactions the server signs for everyone together: a ceiling on what a leaked session or a bug can do. */
  serverSignGlobal: { limit: 600, windowMs: 60_000 },
  /** Google sign-ins started per IP address. */
  googleSignInIp: { limit: 30, windowMs: 10 * 60_000 },
  /** Link challenges per Google account. */
  linkChallengeGoogle: { limit: 10, windowMs: 10 * 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitBucket = keyof typeof RATE_LIMITS;

/** Start of the window containing `now`. */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Seconds until the window containing `now` ends (for a "try again in" message). */
export function retryAfterSeconds(now: Date, windowMs: number): number {
  return Math.max(1, Math.ceil((windowStart(now, windowMs).getTime() + windowMs - now.getTime()) / 1000));
}

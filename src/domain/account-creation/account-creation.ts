import { normaliseEmail } from "@/domain/account-link/email";

import type { NameRefusal } from "./account-name-policy";

/**
 * Account creation for Google users without a Hive account (docs/AUTH.md §10). Pure: eligibility,
 * the request states, the queue position and the honest expected wait, and the DTO the browser
 * gets. The step-by-step processing is `creation-machine.ts`; the DAL is `account-creation.data.ts`.
 */

/** Gmail only at first (owner, 2026-12-23): Google's own mailboxes, whose aliases we can fold. */
export const CREATION_EMAIL_DOMAINS: ReadonlySet<string> = new Set(["gmail.com", "googlemail.com"]);

/** Whether `email` (as Google reported it, verified) is a Gmail address. */
export function isGmailAddress(email: string): boolean {
  const text = email.normalize("NFKC").trim().toLowerCase();
  const at = text.lastIndexOf("@");
  return at > 0 && CREATION_EMAIL_DOMAINS.has(text.slice(at + 1));
}

/**
 * The normalised mailbox a Gmail address belongs to (dots and `+tag` dropped, googlemail → gmail):
 * the one rule `normaliseEmail` from account-link. Its keyed hash is what is stored. Null when the
 * address is not Gmail or not usable.
 */
export function creationEmailKey(email: string): string | null {
  return isGmailAddress(email) ? normaliseEmail(email) : null;
}

export const REQUEST_STATES = ["waiting", "creating", "created", "failed", "cancelled"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** States that hold the Google account's one creation, the mailbox and the name: a request in them blocks another. */
export const HOLDING_STATES: readonly RequestState[] = ["waiting", "creating", "created"];
/** States still in the queue. */
export const QUEUED_STATES: readonly RequestState[] = ["waiting", "creating"];

export const isRequestState = (value: string): value is RequestState => (REQUEST_STATES as readonly string[]).includes(value);

/**
 * Why a Google account cannot ask for an account now, one message each (`AccountCreation.refusals`):
 * - `switched-off`: creation is off on this site (or not configured);
 * - `not-gmail`: only Gmail addresses for now;
 * - `already-linked`: this Google account already has a Hive account linked;
 * - `already-created`: this Google account (or another alias of its mailbox) already got one;
 * - `queue-full`: the queue is at its limit; try later;
 * - `rate-limited`: too many requests from here; try later.
 */
export const CREATION_REFUSALS = ["switched-off", "not-gmail", "already-linked", "already-created", "queue-full", "rate-limited"] as const;
export type CreationRefusal = (typeof CREATION_REFUSALS)[number];

export interface EligibilityFacts {
  /** The kill switch is off, or the active key / custody secrets are not ready. */
  offered: boolean;
  email: string;
  linkedAccount: string | null;
  /** A holding request (waiting, creating, created) exists for this Google account's `sub`. */
  subHasRequest: boolean;
  /** A holding request exists for this mailbox (any alias, any Google account). */
  mailboxHasRequest: boolean;
}

/** The ONE eligibility rule, in order of what the person can do about it. */
export function creationRefusal(facts: EligibilityFacts): CreationRefusal | null {
  if (!facts.offered) return "switched-off";
  if (facts.subHasRequest || facts.mailboxHasRequest) return "already-created";
  if (facts.linkedAccount) return "already-linked";
  if (!isGmailAddress(facts.email) || creationEmailKey(facts.email) === null) return "not-gmail";
  return null;
}

/** People ahead in the queue and the creator's tokens, as an honest expected wait. */
export type ExpectedWait =
  /** A token is there for this request: minutes. */
  | { kind: "soon" }
  /** About `days` days, at the current claim rate. */
  | { kind: "days"; days: number };

/**
 * `position` 1 = next. With `tokens` claimed tokens on hand, the first `tokens` requests are
 * served at once; everyone after waits for new tokens at `tokensPerDay`. Rounded up to whole days.
 */
export function expectedWait(position: number, tokens: number | null, tokensPerDay: number): ExpectedWait {
  const onHand = Math.max(0, tokens ?? 0);
  if (position <= onHand) return { kind: "soon" };
  return { kind: "days", days: Math.max(1, Math.ceil((position - onHand) / Math.max(tokensPerDay, 0.001))) };
}

/** What the browser shows about the person's own request (their own only; never another's). */
export type CreationStatus =
  | { kind: "unavailable"; refusal: CreationRefusal }
  | { kind: "eligible" }
  | { kind: "queued"; account: string; state: "waiting" | "creating"; position: number; wait: ExpectedWait; requestedAt: string }
  | { kind: "created"; account: string }
  | { kind: "failed"; account: string; reason: FailureReason };

/** Why a request failed (the person may ask again with another name, or the same one when it is free). */
export type FailureReason = "name-taken" | "broadcast-failed";

/** Why a name cannot be requested: the policy's reasons, or `taken` (exists on chain, or reserved by another request). */
export type NameAvailability = { available: true; name: string } | { available: false; reason: NameRefusal | "taken" | "unknown" };

import type { RequestState } from "./account-creation";

/**
 * The account creation state machine (docs/AUTH.md §10 "Processing and crash safety"). Pure: given
 * what is stored and what the chain says, the ONE next step. The job (`processCreationQueue` in
 * account-creation.data.ts) performs a step, commits, reads the facts again and asks again, so a
 * crash at any point resumes from stored facts and the chain, never from memory.
 *
 * The two guarantees:
 * - **No request spends two tokens.** A token is spent only when an account is created; a request
 *   has one name; a name can be created once. Every broadcast of a request uses the SAME keys
 *   (generated once, stored before the first broadcast), so a repeat can only land if the earlier
 *   one did not, and fails on chain otherwise.
 * - **No account is created on chain with its keys lost.** Keys are generated and committed
 *   (sealed, self-checked) before anything is broadcast; a broadcast is recorded before it is
 *   sent; new keys are never generated once a broadcast was recorded; stored keys are never deleted
 *   in stage 1.
 */

/** What the chain says about the requested name, compared with the request's stored public keys. */
export type ChainAccount =
  /** No account with this name. */
  | "absent"
  /** The account exists with exactly our owner, active, posting (+ the app account) and memo keys. */
  | "ours"
  /** The account exists with other keys: someone else has the name. */
  | "other"
  /** The chain could not be asked. */
  | "unknown";

export interface StepFacts {
  state: RequestState;
  /** The sealed owner key and the public keys are committed for this request. */
  hasKeys: boolean;
  /** Broadcast attempts recorded (each is recorded BEFORE it is sent). */
  broadcasts: number;
  lastBroadcastAt: Date | null;
  chain: ChainAccount;
  /** The creator's claimed tokens; null when unknown. */
  tokens: number | null;
  /** For created requests: the Google ↔ Hive link exists. */
  linked: boolean;
  now: Date;
}

export type Step =
  | { do: "wait"; reason: "no-tokens" | "chain-unknown" | "broadcast-pending" | "inconsistent" }
  /** Nothing more to do for this request. */
  | { do: "none" }
  /** waiting → creating (the head of the queue starts). */
  | { do: "start" }
  /** Generate keys, seal the owner key, commit. */
  | { do: "generate-keys" }
  /** Record the attempt (commit), self-check the stored record, then sign and broadcast. */
  | { do: "broadcast" }
  /** creating → created; then link. */
  | { do: "finish" }
  /** Create the Google ↔ Hive link for a created account. */
  | { do: "link" }
  | { do: "fail"; reason: "name-taken" | "broadcast-failed" };

/**
 * A transaction expires 60 s after the head block it references; after this long from the
 * recorded attempt it can no longer land, so the chain's answer is final.
 */
export const BROADCAST_SETTLE_MS = 90_000;
/** Broadcast attempts before a request fails (each one settled with no account on chain). */
export const MAX_BROADCASTS = 5;

export function nextStep(facts: StepFacts): Step {
  const { state, chain, tokens } = facts;
  if (state === "cancelled" || state === "failed") return { do: "none" };
  if (state === "created") return facts.linked ? { do: "none" } : { do: "link" };

  if (state === "waiting") {
    if (chain === "unknown" || tokens === null) return { do: "wait", reason: "chain-unknown" };
    // A waiting request has no keys, so an existing account is someone else's.
    if (chain !== "absent") return { do: "fail", reason: "name-taken" };
    if (tokens < 1) return { do: "wait", reason: "no-tokens" };
    return { do: "start" };
  }

  // creating
  if (chain === "unknown") return { do: "wait", reason: "chain-unknown" };
  if (chain === "ours") return facts.hasKeys ? { do: "finish" } : { do: "wait", reason: "inconsistent" };
  // Exists with other keys: ours never landed (the name was taken); our stored keys stay, unused.
  if (chain === "other") return { do: "fail", reason: "name-taken" };
  // absent
  if (!facts.hasKeys) return facts.broadcasts === 0 ? { do: "generate-keys" } : { do: "wait", reason: "inconsistent" };
  if (facts.lastBroadcastAt && facts.now.getTime() - facts.lastBroadcastAt.getTime() < BROADCAST_SETTLE_MS) {
    return { do: "wait", reason: "broadcast-pending" };
  }
  if (facts.broadcasts >= MAX_BROADCASTS) return { do: "fail", reason: "broadcast-failed" };
  if (tokens === null) return { do: "wait", reason: "chain-unknown" };
  if (tokens < 1) return { do: "wait", reason: "no-tokens" };
  return { do: "broadcast" };
}

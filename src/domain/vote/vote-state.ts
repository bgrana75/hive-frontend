import type { ViewerVote } from "@/domain/viewer/viewer";

import { directionOf, percentToWeight, rsharesToMilliHbd, voteRshares, type VotePower } from "./vote";

/**
 * The state machine behind the vote badge, pure so it is tested without a browser:
 *
 * - Viewer state loaded: the known vote (HafSQL plus the viewer's pending vote) replaces "unknown".
 * - Vote: the arrow changes at once and the item is "sending" (further clicks wait); the payout
 *   shown moves by the estimated change only (the new vote's estimate minus the old vote's value),
 *   because the real payout arrives with the next refresh.
 * - Confirm: the broadcast was accepted; the wished vote becomes the known one.
 * - Roll back: refused or cancelled; back to the known vote and the payout as it was.
 */

export type VotePhase = "idle" | "sending";

export interface VoteItemState {
  author: string;
  permlink: string;
  /** The page's payout, milli-HBD (PayoutDisplay.milliHbd). */
  basePayout: number;
  /** The viewer's vote as last known; null = no vote. */
  known: ViewerVote | null;
  /** Whether `known` came from the viewer state (false: not loaded or unknown, shown as no vote). */
  loaded: boolean;
  /** The weight being sent, while sending. */
  wish: number | null;
  phase: VotePhase;
  /** Estimated payout change from this viewer's votes on this page, milli-HBD (confirmed). */
  adjust: number;
  /** The change the vote in flight would add, applied while it is sending. */
  pendingAdjust: number;
  /**
   * Whether the viewer had a vote when their state first loaded: the live vote count already
   * includes it, so the count shown moves only by the viewer's change since (`countDelta`).
   */
  votedAtLoad: boolean;
}

export function newVoteItem(target: { author: string; permlink: string }, basePayout: number): VoteItemState {
  return { ...target, basePayout, known: null, loaded: false, wish: null, phase: "idle", adjust: 0, pendingAdjust: 0, votedAtLoad: false };
}

/**
 * What the badge shows: the direction of the viewer's vote, its weight, the payout with the
 * estimate, and the viewer's change to the vote count on this page (+1 a new vote, −1 a removed
 * one, 0 otherwise; optimistic while sending).
 */
export function displayedVote(item: VoteItemState): { weight: number; direction: "up" | "down" | null; payout: number; estimated: boolean; countDelta: number } {
  const weight = item.phase === "sending" && item.wish !== null ? item.wish : (item.known?.weight ?? 0);
  const adjust = item.adjust + (item.phase === "sending" ? item.pendingAdjust : 0);
  const countDelta = (weight !== 0 ? 1 : 0) - (item.votedAtLoad ? 1 : 0);
  return { weight, direction: directionOf(weight), payout: Math.max(0, item.basePayout + adjust), estimated: adjust !== 0, countDelta };
}

/** The viewer state arrived (null: unknown, the badge acts as if there were no vote). Ignored while sending. */
export function applyViewerVote(item: VoteItemState, vote: ViewerVote | null | undefined): VoteItemState {
  if (item.phase === "sending" || vote === undefined) return item;
  return { ...item, known: vote, loaded: true, votedAtLoad: item.loaded ? item.votedAtLoad : vote !== null };
}

/**
 * The weight a click on an arrow sends: the same direction as the current vote removes it
 * (weight 0); otherwise a vote of `percent` in that direction.
 */
export function clickWeight(item: VoteItemState, direction: "up" | "down", percent: number): number {
  return displayedVote(item).direction === direction ? 0 : percentToWeight(percent, direction);
}

/** The current vote's value in milli-HBD, from its rshares (0 when unknown). */
const knownValue = (item: VoteItemState, power: VotePower | null) =>
  item.known && power ? rsharesToMilliHbd(item.known.rshares, power.hbdPerRshare) : 0;

/** Starts sending `weight`. `power` (when loaded) gives the estimate; without it the payout does not move. */
export function startVote(item: VoteItemState, weight: number, power: VotePower | null): VoteItemState {
  if (item.phase === "sending") return item;
  const estimate = power ? rsharesToMilliHbd(voteRshares(power, weight), power.hbdPerRshare) : 0;
  return { ...item, wish: weight, phase: "sending", pendingAdjust: power ? estimate - knownValue(item, power) : 0 };
}

/** The broadcast was accepted. The new vote's rshares are our estimate until the chain's arrive. */
export function confirmVote(item: VoteItemState, power: VotePower | null): VoteItemState {
  if (item.phase !== "sending" || item.wish === null) return item;
  const known = item.wish === 0 ? null : { weight: item.wish, rshares: power ? voteRshares(power, item.wish) : 0 };
  return { ...item, known, loaded: true, wish: null, phase: "idle", adjust: item.adjust + item.pendingAdjust, pendingAdjust: 0 };
}

/** The broadcast failed or was cancelled. */
export function rollBackVote(item: VoteItemState): VoteItemState {
  if (item.phase !== "sending") return item;
  return { ...item, wish: null, phase: "idle", pendingAdjust: 0 };
}

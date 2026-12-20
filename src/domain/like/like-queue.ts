import { MAX_LIKES_PER_TRANSACTION, type LikeAction, type LikeIntent, type LikeTarget, type LikeViewerState } from "./like";

/**
 * The state machine behind the heart (LIKES_SPEC §6), pure so it is tested without a browser:
 *
 * - Tap: the heart and count change at once (optimistic) and the item is queued.
 * - Tapping again before the batch is sent cancels out: nothing is broadcast.
 * - Flush: up to MAX_LIKES_PER_TRANSACTION queued items are sent in one transaction ("sending";
 *   further taps on them wait).
 * - Confirm: the broadcast succeeded; the wished state becomes the known state.
 * - Roll back: the wallet refused or failed; the item returns to its known state.
 * - Viewer state loaded: the known state is replaced by the server's (their pending likes included).
 */

export type LikePhase = "idle" | "queued" | "sending";

export interface LikeItemState {
  author: string;
  permlink: string;
  /** What the server last said (or the page's count and "not liked" before the viewer state loads). */
  known: LikeViewerState;
  /** What the user asked for and the chain does not know yet; null when nothing is pending. */
  wish: boolean | null;
  phase: LikePhase;
}

/** What the heart shows. */
export function displayedLike(item: LikeItemState): LikeViewerState {
  if (item.wish === null || item.wish === item.known.liked) return item.known;
  return { liked: item.wish, count: Math.max(0, item.known.count + (item.wish ? 1 : -1)) };
}

export function newLikeItem(target: LikeTarget, count: number): LikeItemState {
  return { ...target, known: { liked: false, count }, wish: null, phase: "idle" };
}

/** A tap on the heart. Ignored while the item's broadcast is in flight. */
export function toggleLike(item: LikeItemState): LikeItemState {
  if (item.phase === "sending") return item;
  const next = !displayedLike(item).liked;
  if (next === item.known.liked) return { ...item, wish: null, phase: "idle" };
  return { ...item, wish: next, phase: "queued" };
}

/** The intents to send now (oldest first, at most one transaction's worth); marks them as sending. */
export function takeBatch(items: readonly LikeItemState[]): { batch: LikeIntent[]; items: LikeItemState[] } {
  const batch: LikeIntent[] = [];
  const next = items.map((item) => {
    if (item.phase !== "queued" || item.wish === null || batch.length >= MAX_LIKES_PER_TRANSACTION) return item;
    const action: LikeAction = item.wish ? "like" : "unlike";
    batch.push({ author: item.author, permlink: item.permlink, action });
    return { ...item, phase: "sending" as const };
  });
  return { batch, items: next };
}

/** The broadcast succeeded: the wish is now the known state. */
export function confirmLike(item: LikeItemState): LikeItemState {
  if (item.phase !== "sending") return item;
  return { ...item, known: displayedLike(item), wish: null, phase: "idle" };
}

/** The broadcast failed or was cancelled: back to the known state. */
export function rollBackLike(item: LikeItemState): LikeItemState {
  if (item.phase !== "sending") return item;
  return { ...item, wish: null, phase: "idle" };
}

/** The server's view arrived. A wish it already reflects is dropped; one still in flight is kept. */
export function applyViewerState(item: LikeItemState, known: LikeViewerState): LikeItemState {
  const wish = item.wish !== null && item.wish === known.liked && item.phase !== "sending" ? null : item.wish;
  return { ...item, known, wish, phase: wish === null && item.phase === "queued" ? "idle" : item.phase };
}

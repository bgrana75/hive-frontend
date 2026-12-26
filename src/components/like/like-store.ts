import type { ChainErrorCode, ChainResult, SentTransaction } from "@/chain";
import { contentKey } from "@/domain/content/content";
import { MAX_LIKE_STATE_TARGETS, type LikeIntent, type LikeTarget, type LikeViewerState } from "@/domain/like/like";
import type { Session } from "@/domain/session/session";
import {
  applyViewerState,
  confirmLike,
  displayedLike,
  newLikeItem,
  rollBackLike,
  takeBatch,
  toggleLike,
  type LikeItemState,
} from "@/domain/like/like-queue";

/**
 * The browser's like state for every heart on the page, in one store (LIKES_SPEC §6):
 * - each heart registers its item with the count the (cached, public) page rendered;
 * - when someone is logged in, the viewer's state for all registered items is fetched in one
 *   batched request (never one per card) and replaces the rendered counts;
 * - taps change the heart at once and are sent in batches (`broadcast`: the one posting switch,
 *   which signs in the wallet or on our server and records them as pending on our server either
 *   way, src/domain/signing/posting.chain.ts); a failure rolls the hearts back.
 * The transitions themselves are the pure functions in src/domain/like/like-queue.ts.
 */

/** Taps within this time go into one transaction (one wallet approval), and a tap undone in it sends nothing. */
export const LIKE_BATCH_DELAY_MS = 1_200;
/** Hearts mounting within this time share one viewer-state request. */
const STATE_BATCH_DELAY_MS = 50;

/** Who sends the likes: the account, and how its session signs (the one switch picks the way). */
export type LikeSender = Pick<Session, "account" | "signing">;

export interface LikeStoreDeps {
  fetchStates: (targets: LikeTarget[]) => Promise<Record<string, LikeViewerState> | null>;
  broadcast: (sender: LikeSender, intents: LikeIntent[]) => Promise<ChainResult<SentTransaction>>;
  onError: (error: ChainErrorCode) => void;
  /** Timer functions, replaceable in tests. */
  schedule?: (run: () => void, ms: number) => unknown;
}

export interface LikeStore {
  register(target: LikeTarget, count: number): void;
  get(key: string): LikeItemState | undefined;
  subscribe(key: string, listener: () => void): () => void;
  toggle(key: string, sender: LikeSender): void;
  /** Likes the item unless it is already shown liked (a double tap: it only ever likes). */
  like(key: string, sender: LikeSender): void;
  /**
   * How many times the reader pressed this item's heart (or double-tapped it) on this page: changes
   * together with the press's optimistic state, so the heart moves at the press (`likeMotion`), and
   * never for the server's state or a rollback.
   */
  taps(key: string): number;
  /** The viewer: another account reloads the hearts; the same account with a new signing mode only updates how they are sent. */
  setSender(sender: LikeSender | null): void;
  /** Sends what is queued now (tests; normally a timer does it). */
  flush(): Promise<void>;
}

export function createLikeStore({ fetchStates, broadcast, onError, schedule = setTimeout }: LikeStoreDeps): LikeStore {
  const items = new Map<string, LikeItemState>();
  const listeners = new Map<string, Set<() => void>>();
  /** Keys whose viewer state is loaded for the current account. */
  const loaded = new Set<string>();
  const wanted = new Set<string>();
  const tapCounts = new Map<string, number>();
  let sender: LikeSender | null = null;
  let stateTimer = false;
  let flushTimer = false;
  let flushing = false;

  const notify = (key: string) => listeners.get(key)?.forEach((listener) => listener());
  const update = (key: string, next: LikeItemState) => {
    if (items.get(key) === next) return;
    items.set(key, next);
    notify(key);
  };

  function requestStates() {
    if (!sender || stateTimer) return;
    stateTimer = true;
    schedule(() => void loadStates(), STATE_BATCH_DELAY_MS);
  }

  async function loadStates() {
    stateTimer = false;
    const forAccount = sender?.account ?? null;
    const keys = [...wanted].filter((key) => !loaded.has(key));
    wanted.clear();
    for (let start = 0; start < keys.length && forAccount; start += MAX_LIKE_STATE_TARGETS) {
      const chunk = keys.slice(start, start + MAX_LIKE_STATE_TARGETS);
      const targets = chunk.flatMap((key) => {
        const item = items.get(key);
        return item ? [{ author: item.author, permlink: item.permlink }] : [];
      });
      const states = await fetchStates(targets).catch(() => null);
      if (!states || sender?.account !== forAccount) continue;
      for (const key of chunk) {
        const item = items.get(key);
        const state = states[key];
        if (!item || !state) continue;
        loaded.add(key);
        update(key, applyViewerState(item, state));
      }
    }
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = true;
    schedule(() => {
      flushTimer = false;
      void flush();
    }, LIKE_BATCH_DELAY_MS);
  }

  async function flush() {
    if (flushing || !sender) return;
    const { batch, items: next } = takeBatch([...items.values()]);
    if (batch.length === 0) return;
    flushing = true;
    const from = sender;
    for (const item of next) update(contentKey(item.author, item.permlink), item);
    const keys = batch.map(({ author, permlink }) => contentKey(author, permlink));
    const result = await broadcast(from, batch);
    if (result.ok) {
      for (const key of keys) {
        const item = items.get(key);
        if (item) update(key, confirmLike(item));
      }
    } else {
      for (const key of keys) {
        const item = items.get(key);
        if (item) update(key, rollBackLike(item));
      }
      onError(result.error);
    }
    flushing = false;
    if ([...items.values()].some((item) => item.phase === "queued")) scheduleFlush();
  }

  return {
    register(target, count) {
      const key = contentKey(target.author, target.permlink);
      const existing = items.get(key);
      if (!existing) update(key, newLikeItem(target, count));
      else if (!loaded.has(key) && existing.phase === "idle" && existing.known.count !== count) {
        update(key, { ...existing, known: { ...existing.known, count } });
      }
      if (sender && !loaded.has(key)) {
        wanted.add(key);
        requestStates();
      }
    },
    get: (key) => items.get(key),
    subscribe(key, listener) {
      const set = listeners.get(key) ?? new Set();
      set.add(listener);
      listeners.set(key, set);
      return () => void set.delete(listener);
    },
    toggle(key, as) {
      const item = items.get(key);
      if (!item) return;
      this.setSender(as);
      tapCounts.set(key, (tapCounts.get(key) ?? 0) + 1);
      const next = toggleLike(item);
      update(key, next);
      if (next.phase === "queued") scheduleFlush();
    },
    like(key, as) {
      const item = items.get(key);
      if (!item || displayedLike(item).liked) return;
      this.toggle(key, as);
    },
    taps: (key) => tapCounts.get(key) ?? 0,
    setSender(nextSender) {
      const previous = sender?.account ?? null;
      sender = nextSender ? { account: nextSender.account, signing: nextSender.signing } : null;
      const next = nextSender?.account ?? null;
      if (next === previous) return;
      loaded.clear();
      for (const [key, item] of items) {
        // Another (or no) viewer: forget the previous viewer's hearts; counts stay as rendered.
        if (item.known.liked || item.wish !== null) update(key, { ...item, known: { ...item.known, liked: false }, wish: null, phase: "idle" });
        if (next) wanted.add(key);
      }
      requestStates();
    },
    flush,
  };
}

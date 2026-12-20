import type { ChainErrorCode, ChainResult } from "@/chain";
import { contentKey } from "@/domain/content/content";
import { MAX_LIKE_STATE_TARGETS, type LikeIntent, type LikeTarget, type LikeViewerState } from "@/domain/like/like";
import {
  applyViewerState,
  confirmLike,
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
 * - taps change the heart at once and are sent in batches through the wallet (`broadcast`), then
 *   recorded as pending on our server (`record`); a failure rolls the hearts back.
 * The transitions themselves are the pure functions in src/domain/like/like-queue.ts.
 */

/** Taps within this time go into one transaction (one wallet approval), and a tap undone in it sends nothing. */
export const LIKE_BATCH_DELAY_MS = 1_200;
/** Hearts mounting within this time share one viewer-state request. */
const STATE_BATCH_DELAY_MS = 50;

export interface LikeStoreDeps {
  fetchStates: (targets: LikeTarget[]) => Promise<Record<string, LikeViewerState> | null>;
  broadcast: (account: string, intents: LikeIntent[]) => Promise<ChainResult<{ txId: string | null }>>;
  record: (intents: LikeIntent[], txId: string | null) => Promise<unknown>;
  onError: (error: ChainErrorCode) => void;
  /** Timer functions, replaceable in tests. */
  schedule?: (run: () => void, ms: number) => unknown;
}

export interface LikeStore {
  register(target: LikeTarget, count: number): void;
  get(key: string): LikeItemState | undefined;
  subscribe(key: string, listener: () => void): () => void;
  toggle(key: string, account: string): void;
  setAccount(account: string | null): void;
  /** Sends what is queued now (tests; normally a timer does it). */
  flush(): Promise<void>;
}

export function createLikeStore({ fetchStates, broadcast, record, onError, schedule = setTimeout }: LikeStoreDeps): LikeStore {
  const items = new Map<string, LikeItemState>();
  const listeners = new Map<string, Set<() => void>>();
  /** Keys whose viewer state is loaded for the current account. */
  const loaded = new Set<string>();
  const wanted = new Set<string>();
  let account: string | null = null;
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
    if (!account || stateTimer) return;
    stateTimer = true;
    schedule(() => void loadStates(), STATE_BATCH_DELAY_MS);
  }

  async function loadStates() {
    stateTimer = false;
    const forAccount = account;
    const keys = [...wanted].filter((key) => !loaded.has(key));
    wanted.clear();
    for (let start = 0; start < keys.length && forAccount; start += MAX_LIKE_STATE_TARGETS) {
      const chunk = keys.slice(start, start + MAX_LIKE_STATE_TARGETS);
      const targets = chunk.flatMap((key) => {
        const item = items.get(key);
        return item ? [{ author: item.author, permlink: item.permlink }] : [];
      });
      const states = await fetchStates(targets).catch(() => null);
      if (!states || account !== forAccount) continue;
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
    if (flushing || !account) return;
    const { batch, items: next } = takeBatch([...items.values()]);
    if (batch.length === 0) return;
    flushing = true;
    const sender = account;
    for (const item of next) update(contentKey(item.author, item.permlink), item);
    const keys = batch.map(({ author, permlink }) => contentKey(author, permlink));
    const result = await broadcast(sender, batch);
    if (result.ok) {
      await record(batch, result.value.txId).catch(() => undefined);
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
      if (account && !loaded.has(key)) {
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
      if (account !== as) this.setAccount(as);
      const next = toggleLike(item);
      update(key, next);
      if (next.phase === "queued") scheduleFlush();
    },
    setAccount(next) {
      if (next === account) return;
      account = next;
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

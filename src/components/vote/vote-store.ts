import type { ChainErrorCode, ChainResult, SentTransaction } from "@/chain";
import { contentKey } from "@/domain/content/content";
import type { Session } from "@/domain/session/session";
import type { ViewerVote } from "@/domain/viewer/viewer";
import { DEFAULT_VOTE_PREFERENCES, MIN_VOTE_INTERVAL_MS, type VoteInput, type VotePower, type VotePreferences } from "@/domain/vote/vote";
import { applyViewerVote, confirmVote, newVoteItem, rollBackVote, startVote, type VoteItemState } from "@/domain/vote/vote-state";

/**
 * The browser's vote state for every badge on the page, in one store:
 * - each badge registers its item with the payout the (cached, public) page rendered;
 * - when someone is logged in, their votes on all registered items are fetched in one batched
 *   viewer-state request;
 * - a vote changes the badge at once (vote-state.ts) and is sent through the one posting switch
 *   (the wallet, or our server for sessions it signs for); votes are spaced by the chain's
 *   minimum interval; a failure rolls the badge back;
 * - the viewer's vote context (voting power for the estimate, their one-click weights) is loaded
 *   once, the first time it is needed.
 */

export type VoteSender = Pick<Session, "account" | "signing">;

export interface VoteContext {
  power: VotePower | null;
  preferences: VotePreferences;
}

export interface VoteStoreDeps {
  fetchVotes: (targets: { author: string; permlink: string }[]) => Promise<Record<string, ViewerVote | null> | null>;
  loadContext: () => Promise<VoteContext | null>;
  send: (sender: VoteSender, input: VoteInput) => Promise<ChainResult<SentTransaction>>;
  savePreferences: (preferences: VotePreferences) => Promise<unknown>;
  onError: (error: ChainErrorCode) => void;
  schedule?: (run: () => void, ms: number) => unknown;
  now?: () => number;
}

export interface VoteStore {
  register(target: { author: string; permlink: string }, basePayout: number): void;
  get(key: string): VoteItemState | undefined;
  subscribe(key: string, listener: () => void): () => void;
  setSender(sender: VoteSender | null): void;
  /** Votes `weight` (basis points, 0 removes) on the item. */
  vote(key: string, weight: number, sender: VoteSender): Promise<void>;
  /** The loaded context, or null before it is loaded. */
  context(): VoteContext | null;
  subscribeContext(listener: () => void): () => void;
  /** Loads the context if needed (once; a failure leaves defaults and allows a retry later). */
  ensureContext(): Promise<VoteContext>;
  /** Remembers new one-click weights for this user (the weight control's last choice, or Settings). */
  setPreferences(preferences: VotePreferences): void;
}

/** Badges mounting within this time share one viewer-state request. */
const STATE_BATCH_DELAY_MS = 50;

export function createVoteStore({ fetchVotes, loadContext, send, savePreferences, onError, schedule = setTimeout, now = Date.now }: VoteStoreDeps): VoteStore {
  const items = new Map<string, VoteItemState>();
  const listeners = new Map<string, Set<() => void>>();
  const contextListeners = new Set<() => void>();
  const loaded = new Set<string>();
  const wanted = new Set<string>();
  let sender: VoteSender | null = null;
  let stateTimer = false;
  let context: VoteContext | null = null;
  let contextLoad: Promise<VoteContext> | null = null;
  let lastSentAt = 0;

  const notify = (key: string) => listeners.get(key)?.forEach((listener) => listener());
  const update = (key: string, next: VoteItemState) => {
    if (items.get(key) === next) return;
    items.set(key, next);
    notify(key);
  };
  const setContext = (next: VoteContext | null) => {
    context = next;
    contextListeners.forEach((listener) => listener());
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
    if (!forAccount || keys.length === 0) return;
    const targets = keys.flatMap((key) => {
      const item = items.get(key);
      return item ? [{ author: item.author, permlink: item.permlink }] : [];
    });
    const votes = await fetchVotes(targets).catch(() => null);
    if (!votes || sender?.account !== forAccount) return;
    for (const key of keys) {
      const item = items.get(key);
      if (!item || !(key in votes)) continue;
      loaded.add(key);
      update(key, applyViewerVote(item, votes[key]));
    }
  }

  const wait = (ms: number) => new Promise<void>((resolve) => schedule(resolve, ms));

  const store: VoteStore = {
    register(target, basePayout) {
      const key = contentKey(target.author, target.permlink);
      const existing = items.get(key);
      if (!existing) update(key, newVoteItem(target, basePayout));
      else if (existing.basePayout !== basePayout && existing.phase === "idle") update(key, { ...existing, basePayout });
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
    setSender(next) {
      const previous = sender?.account ?? null;
      sender = next ? { account: next.account, signing: next.signing } : null;
      if ((next?.account ?? null) === previous) return;
      loaded.clear();
      setContext(null);
      contextLoad = null;
      for (const [key, item] of items) {
        // Another (or no) viewer: forget the previous viewer's votes; payouts stay as rendered.
        update(key, newVoteItem(item, item.basePayout));
        if (next) wanted.add(key);
      }
      requestStates();
    },
    async vote(key, weight, as) {
      const item = items.get(key);
      if (!item || item.phase === "sending") return;
      store.setSender(as);
      const ctx = context ?? (await store.ensureContext().catch(() => null));
      const current = items.get(key);
      if (!current || current.phase === "sending") return;
      update(key, startVote(current, weight, ctx?.power ?? null));
      const gap = lastSentAt + MIN_VOTE_INTERVAL_MS - now();
      if (gap > 0) await wait(gap);
      lastSentAt = now();
      const result = await send({ account: as.account, signing: as.signing }, { author: item.author, permlink: item.permlink, weight });
      const after = items.get(key);
      if (!after) return;
      if (result.ok) update(key, confirmVote(after, context?.power ?? null));
      else {
        update(key, rollBackVote(after));
        onError(result.error);
      }
    },
    context: () => context,
    subscribeContext(listener) {
      contextListeners.add(listener);
      return () => void contextListeners.delete(listener);
    },
    ensureContext() {
      if (context) return Promise.resolve(context);
      if (!contextLoad) {
        const forAccount = sender?.account ?? null;
        contextLoad = loadContext()
          .catch(() => null)
          .then((loadedContext) => {
            const next = loadedContext ?? { power: null, preferences: DEFAULT_VOTE_PREFERENCES };
            if (sender?.account === forAccount && loadedContext) setContext(next);
            else contextLoad = null;
            return next;
          });
      }
      return contextLoad;
    },
    setPreferences(preferences) {
      const current = context ?? { power: null, preferences };
      if (current.preferences.upPercent === preferences.upPercent && current.preferences.downPercent === preferences.downPercent && context) return;
      setContext({ ...current, preferences });
      void savePreferences(preferences).catch(() => undefined);
    },
  };
  return store;
}

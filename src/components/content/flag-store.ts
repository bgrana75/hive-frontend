import type { ChainErrorCode } from "@/chain";
import type { Session } from "@/domain/session/session";
import { applyKnownToggle, confirmToggle, newToggle, rollBackToggle, startToggle, type ToggleState } from "@/lib/optimistic-toggle";

/**
 * The viewer's on/off relations shown on a page, in one store: following an account (`follow`),
 * membership of a community (`community`), a saved post (`save`, target `author/permlink`), a
 * reblogged post (`reblog`, target `author/permlink`) and a post marked "Not interested"
 * (`notInterested`, target `author/permlink`).
 * Buttons register what they show; the viewer's state for all of them is read in one batched
 * viewer-state request; a press changes the button at once (src/lib/optimistic-toggle.ts) and is
 * sent (follow and join through the one posting switch, save through its Server Action); a failure
 * rolls back. Unknown state (not answered) shows "off", and pressing it then turns it on, which is
 * harmless: following, joining, saving, reblogging and marking are idempotent.
 */

export type FlagKind = "follow" | "community" | "save" | "reblog" | "notInterested";

/** What sending a change answered: the posting switch's result, or a Server Action's in the same shape. */
export type FlagSendResult = { ok: true } | { ok: false; error: ChainErrorCode };
export type FlagSender = Pick<Session, "account" | "signing">;

export const flagKey = (kind: FlagKind, target: string) => `${kind}:${target}`;

export interface FlagStoreDeps {
  fetchFlags: (query: { follows: string[]; communities: string[]; saves: string[]; reblogs: string[]; notInterested?: string[] }) => Promise<{
    follows: Record<string, boolean> | null;
    communities: Record<string, boolean> | null;
    saves?: Record<string, boolean> | null;
    reblogs?: Record<string, boolean> | null;
    notInterested?: Record<string, boolean> | null;
  }>;
  send: (sender: FlagSender, kind: FlagKind, target: string, on: boolean) => Promise<FlagSendResult>;
  onError: (error: ChainErrorCode, kind: FlagKind) => void;
  schedule?: (run: () => void, ms: number) => unknown;
}

export interface FlagStore {
  register(kind: FlagKind, target: string): void;
  get(key: string): ToggleState | undefined;
  subscribe(key: string, listener: () => void): () => void;
  setSender(sender: FlagSender | null): void;
  toggle(kind: FlagKind, target: string, sender: FlagSender): Promise<void>;
}

const STATE_BATCH_DELAY_MS = 50;

export function createFlagStore({ fetchFlags, send, onError, schedule = setTimeout }: FlagStoreDeps): FlagStore {
  const items = new Map<string, ToggleState>();
  const listeners = new Map<string, Set<() => void>>();
  const loaded = new Set<string>();
  const wanted = new Map<string, { kind: FlagKind; target: string }>();
  let sender: FlagSender | null = null;
  let timer = false;

  const update = (key: string, next: ToggleState) => {
    if (items.get(key) === next) return;
    items.set(key, next);
    listeners.get(key)?.forEach((listener) => listener());
  };

  function requestStates() {
    if (!sender || timer) return;
    timer = true;
    schedule(() => void loadStates(), STATE_BATCH_DELAY_MS);
  }

  async function loadStates() {
    timer = false;
    const forAccount = sender?.account ?? null;
    // Never ask whether the viewer follows themselves (the button hides once the session is known).
    const batch = [...wanted.entries()].filter(([key, entry]) => !loaded.has(key) && !(entry.kind === "follow" && entry.target === forAccount));
    wanted.clear();
    if (!forAccount || batch.length === 0) return;
    const pick = (kind: FlagKind) => batch.filter(([, entry]) => entry.kind === kind).map(([, entry]) => entry.target);
    const notInterested = pick("notInterested");
    const answer = await fetchFlags({
      follows: pick("follow"),
      communities: pick("community"),
      saves: pick("save"),
      reblogs: pick("reblog"),
      ...(notInterested.length > 0 ? { notInterested } : {}),
    }).catch(() => null);
    if (!answer || sender?.account !== forAccount) return;
    const parts = {
      follow: answer.follows,
      community: answer.communities,
      save: answer.saves ?? null,
      reblog: answer.reblogs ?? null,
      notInterested: answer.notInterested ?? null,
    };
    for (const [key, { kind, target }] of batch) {
      const part = parts[kind];
      const item = items.get(key);
      if (!item || !part || !(target in part)) continue;
      loaded.add(key);
      update(key, applyKnownToggle(item, part[target]));
    }
  }

  const store: FlagStore = {
    register(kind, target) {
      const key = flagKey(kind, target);
      if (!items.has(key)) update(key, newToggle());
      if (sender && !loaded.has(key)) {
        wanted.set(key, { kind, target });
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
      for (const key of items.keys()) {
        update(key, newToggle());
        const [kind, ...rest] = key.split(":");
        if (next) wanted.set(key, { kind: kind as FlagKind, target: rest.join(":") });
      }
      requestStates();
    },
    async toggle(kind, target, as) {
      const key = flagKey(kind, target);
      const item = items.get(key) ?? newToggle();
      if (item.phase === "sending") return;
      store.setSender(as);
      const started = startToggle(items.get(key) ?? item);
      update(key, started);
      const result = await send({ account: as.account, signing: as.signing }, kind, target, started.wish === true);
      const after = items.get(key);
      if (!after) return;
      if (result.ok) update(key, confirmToggle(after));
      else {
        update(key, rollBackToggle(after));
        onError(result.error, kind);
      }
    },
  };
  return store;
}

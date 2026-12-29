import type { ViewerMana } from "@/domain/vote/vote";

/**
 * The logged-in viewer's resource bars in this tab: the stored manabars of their own account, read
 * through one Server Action (`loadViewerMana`) and kept here; the bars compute the level at each
 * moment, so they tick up without reading again. Reads happen only:
 * - once when the account appears (page load, login);
 * - a few seconds after each of the viewer's own posting actions (the chain has it in the next block);
 * - every few minutes while the tab is visible, and on coming back to a tab left longer than that.
 * Never on a hidden tab. A failed read keeps the last good value (or nothing).
 */

/** How often the bars read again while the tab is visible. */
export const MANA_REFRESH_MS = 5 * 60_000;
/** The wait after an own posting action before reading again: a block (3 s) and a margin. */
export const MANA_AFTER_POSTING_MS = 4_000;

export interface ViewerManaStoreDeps {
  load: () => Promise<ViewerMana | null>;
  now?: () => number;
}

export interface ViewerManaStore {
  /** The bars for `account`, or null (not read yet, failed, or another account's). */
  get(account: string): ViewerMana | null;
  subscribe(listener: () => void): () => void;
  /** Reads for `account` unless a read for it is running, or (without `force`) one finished less than MANA_REFRESH_MS ago. */
  refresh(account: string, force?: boolean): Promise<void>;
}

export function createViewerManaStore({ load, now = Date.now }: ViewerManaStoreDeps): ViewerManaStore {
  let current: { account: string; mana: ViewerMana | null; readAt: number } | null = null;
  let running: { account: string; read: Promise<void> } | null = null;
  const listeners = new Set<() => void>();

  return {
    get: (account) => (current?.account === account ? current.mana : null),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    refresh(account, force = false) {
      if (running?.account === account) return running.read;
      if (!force && current?.account === account && now() - current.readAt < MANA_REFRESH_MS) return Promise.resolve();
      const read = load()
        .then(
          (mana) => {
            current = { account, mana, readAt: now() };
          },
          () => {
            // Keep the last good value; try again at the next occasion.
            current = current?.account === account ? { ...current, readAt: now() } : { account, mana: null, readAt: now() };
          },
        )
        .finally(() => {
          if (running?.read === read) running = null;
          listeners.forEach((listener) => listener());
        });
      running = { account, read };
      return read;
    },
  };
}

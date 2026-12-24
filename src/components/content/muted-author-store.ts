/**
 * Which authors on the page the logged-in viewer mutes (their own mutes and the mute lists they
 * follow), read through the one batched viewer-state client: threads and timelines are shared
 * public caches, so their comments and snaps by those authors are folded in the browser. Each author
 * is asked once per account; logged out nothing is muted and nothing is asked. An author not
 * answered yet, or whose answer failed, counts as not muted (shown).
 */

export interface MutedAuthorStoreDeps {
  /** Which of `names` the viewer mutes; null when it could not be read. */
  fetchMuted: (names: string[]) => Promise<Record<string, boolean> | null>;
}

export function createMutedAuthorStore({ fetchMuted }: MutedAuthorStoreDeps) {
  let account: string | null | undefined;
  let muted = new Set<string>();
  let asked = new Set<string>();
  /** Bumped on every change, so `useSyncExternalStore` sees a new snapshot; also drops answers for an older account. */
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => {
    version++;
    listeners.forEach((listener) => listener());
  };

  /** Every author a component named, so a session that arrives later (or changes) asks about them. */
  const wanted = new Set<string>();

  function ask(names: readonly string[]) {
    if (!account) return;
    const fresh = names.filter((name) => !asked.has(name));
    if (fresh.length === 0) return;
    for (const name of fresh) asked.add(name);
    const reading = account;
    fetchMuted(fresh)
      .catch(() => null)
      .then((answer) => {
        if (!answer || account !== reading) return;
        const found = fresh.filter((name) => answer[name]);
        if (found.length === 0) return;
        for (const name of found) muted.add(name);
        emit();
      });
  }

  return {
    version: () => version,
    isMuted: (name: string) => muted.has(name),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The session's account (null when logged out). */
    setAccount(next: string | null) {
      if (next === account) return;
      account = next;
      muted = new Set();
      asked = new Set();
      emit();
      ask([...wanted]);
    },
    /** Authors now on the page: ask about the ones not asked yet. */
    ensure(names: readonly string[]) {
      for (const name of names) wanted.add(name);
      ask([...new Set(names)]);
    },
  };
}

export type MutedAuthorStore = ReturnType<typeof createMutedAuthorStore>;

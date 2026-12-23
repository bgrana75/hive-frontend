/**
 * The viewer's unread notification count for the Alerts badges, read through the one batched
 * viewer-state client (so public pages stay cacheable). It follows the session's account, reads once
 * when a badge first shows, again on `refresh()`, and is set to 0 when the notifications are marked
 * read. `undefined` = not known yet, `null` = none to show (logged out, or not readable).
 */

export interface UnreadStoreDeps {
  fetchUnread: () => Promise<number | null>;
}

export function createUnreadStore({ fetchUnread }: UnreadStoreDeps) {
  let account: string | null = null;
  let value: number | null | undefined;
  let asked = false;
  /** Bumped by every change of account or clear: an answer to an older read is dropped. */
  let generation = 0;
  /** Cleared before the session was known (the notifications page opened while it streamed in). */
  let clearedEarly = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  function refresh() {
    if (!account) return;
    const reading = ++generation;
    asked = true;
    fetchUnread()
      .then((count) => {
        if (generation !== reading) return;
        value = count;
        emit();
      })
      .catch(() => undefined);
  }

  return {
    get: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The session's account (null when logged out). */
    setAccount(next: string | null) {
      if (next === account) return;
      account = next;
      generation++;
      value = next ? undefined : null;
      asked = false;
      if (next && clearedEarly) {
        value = 0;
        asked = true;
      } else if (next && listeners.size > 0) refresh();
      clearedEarly = false;
      emit();
    },
    /** A badge is showing: read the count once. */
    ensure() {
      if (!asked) refresh();
    },
    refresh,
    /** The notifications were marked read. */
    clear() {
      if (account === null) {
        clearedEarly = true;
        return;
      }
      generation++;
      value = 0;
      emit();
    },
  };
}

export type UnreadStore = ReturnType<typeof createUnreadStore>;

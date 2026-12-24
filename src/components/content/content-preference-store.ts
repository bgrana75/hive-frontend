import { DEFAULT_CONTENT_PREFERENCES, type ContentPreferences, type ContentPreferencesUpdate } from "@/domain/content/content-preference";

/**
 * The viewer's content choices in the browser (Settings → Content), read through the one batched
 * viewer-state client so public pages stay shared caches. It follows the session's account: logged
 * out it is the defaults at once; logged in it is read once when a component first needs it (a
 * failed read falls back to the defaults), and set directly when Settings saves a change.
 * `undefined` = not known yet. `confirmed()`: the value is the account's stored choices (read, or
 * saved here), not defaults standing in for a failed read; a choice that clears something (the
 * language cookie) waits for it.
 */

export interface ContentPreferenceStoreDeps {
  fetchPreferences: () => Promise<ContentPreferences | null>;
}

export function createContentPreferenceStore({ fetchPreferences }: ContentPreferenceStoreDeps) {
  let account: string | null | undefined;
  let value: ContentPreferences | undefined;
  let asked = false;
  let confirmed = false;
  /** Bumped by every change of account or local set: an answer to an older read is dropped. */
  let generation = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  function read() {
    if (!account) return;
    const reading = ++generation;
    asked = true;
    fetchPreferences()
      .catch(() => null)
      .then((preferences) => {
        if (generation !== reading) return;
        value = preferences ?? DEFAULT_CONTENT_PREFERENCES;
        confirmed = preferences !== null;
        emit();
      });
  }

  return {
    get: () => value,
    confirmed: () => confirmed,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The session's account (null when logged out). */
    setAccount(next: string | null) {
      if (next === account) return;
      account = next;
      generation++;
      asked = false;
      confirmed = false;
      value = next ? undefined : DEFAULT_CONTENT_PREFERENCES;
      if (next && listeners.size > 0) read();
      emit();
    },
    /** A component needs the choices: read them once. */
    ensure() {
      if (!asked && account) read();
    },
    /** Settings saved a change: the choices it names, the others as they were. */
    update(change: ContentPreferencesUpdate) {
      generation++;
      asked = true;
      confirmed = true;
      value = { ...(value ?? DEFAULT_CONTENT_PREFERENCES), ...change };
      emit();
    },
  };
}

export type ContentPreferenceStore = ReturnType<typeof createContentPreferenceStore>;

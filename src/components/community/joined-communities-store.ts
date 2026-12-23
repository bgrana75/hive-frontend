import type { CommunitySummary } from "@/domain/community/community";

/**
 * The communities the logged-in viewer joined, for the "Your communities" lists (left navigation,
 * directory). Read once per account, lazily (only when a list is on screen), from
 * `/api/viewer/communities`; read again after the viewer joins or leaves one here. Pure state with
 * injected I/O, so it is tested without a browser.
 *
 * `get()` is undefined while unknown (loading, or the session is not known yet), null when there
 * is nothing to show (logged out, or the read failed), else the list.
 */

export type JoinedCommunities = CommunitySummary[] | null | undefined;

export interface JoinedCommunitiesStoreDeps {
  fetchJoined: () => Promise<CommunitySummary[] | null>;
}

export interface JoinedCommunitiesStore {
  get(): JoinedCommunities;
  subscribe(listener: () => void): () => void;
  /** The session's account (null = logged out). A new account starts over. */
  setAccount(account: string | null): void;
  /** Reads the list again (after a join or leave), when someone shows it. */
  refresh(): void;
}

export function createJoinedCommunitiesStore({ fetchJoined }: JoinedCommunitiesStoreDeps): JoinedCommunitiesStore {
  const listeners = new Set<() => void>();
  let account: string | null | undefined;
  let state: JoinedCommunities;
  /** Bumped by every read; an answer from an older read (another account) is dropped. */
  let generation = 0;
  let requested = false;

  const set = (next: JoinedCommunities) => {
    if (next === state) return;
    state = next;
    listeners.forEach((listener) => listener());
  };

  async function load() {
    if (!account || listeners.size === 0) return;
    requested = true;
    const mine = ++generation;
    const list = await fetchJoined().catch(() => null);
    if (mine !== generation) return;
    set(list);
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (account && !requested) void load();
      return () => void listeners.delete(listener);
    },
    setAccount(next) {
      if (next === account) return;
      account = next;
      requested = false;
      generation += 1;
      set(next ? undefined : null);
      void load();
    },
    refresh() {
      void load();
    },
  };
}

/** The real read. Null when logged out or unavailable. */
export async function fetchJoinedCommunities(): Promise<CommunitySummary[] | null> {
  const response = await fetch("/api/viewer/communities", { cache: "no-store" });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null && "communities" in body && Array.isArray(body.communities)
    ? (body.communities as CommunitySummary[])
    : null;
}

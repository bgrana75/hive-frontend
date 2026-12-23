import { contentKey } from "@/domain/content/content";
import { MAX_VOTE_COUNT_TARGETS, type VoteCounts } from "@/domain/vote/vote";

/**
 * The live vote counts of the items on the page (the number next to the vote arrows), public and
 * the same for everyone: every badge registers its item; items registered within a short window
 * go into one request (split by MAX_VOTE_COUNT_TARGETS), after first paint and beside the viewer
 * state. Each item is asked once per page. A count is undefined while unknown and null when it
 * could not be read (the badge then shows no number).
 */

export interface VoteCountStoreDeps {
  fetchCounts: (targets: { author: string; permlink: string }[]) => Promise<VoteCounts | null>;
  schedule?: (run: () => void, ms: number) => unknown;
}

export interface VoteCountStore {
  register(target: { author: string; permlink: string }): void;
  get(key: string): number | null | undefined;
  subscribe(key: string, listener: () => void): () => void;
}

/** Badges mounting within this time share one request. */
const BATCH_DELAY_MS = 50;

export function createVoteCountStore({ fetchCounts, schedule = setTimeout }: VoteCountStoreDeps): VoteCountStore {
  const counts = new Map<string, number | null>();
  const asked = new Set<string>();
  const listeners = new Map<string, Set<() => void>>();
  let queued = new Map<string, { author: string; permlink: string }>();
  let timer = false;

  const set = (key: string, value: number | null) => {
    counts.set(key, value);
    listeners.get(key)?.forEach((listener) => listener());
  };

  async function flush() {
    timer = false;
    const batch = [...queued.entries()];
    queued = new Map();
    const chunks = Array.from({ length: Math.ceil(batch.length / MAX_VOTE_COUNT_TARGETS) }, (_, index) =>
      batch.slice(index * MAX_VOTE_COUNT_TARGETS, (index + 1) * MAX_VOTE_COUNT_TARGETS),
    );
    await Promise.all(
      chunks.map(async (chunk) => {
        const answer = await fetchCounts(chunk.map(([, target]) => target)).catch(() => null);
        // An item HafSQL does not know (just posted, not indexed yet) has no votes yet.
        for (const [key] of chunk) set(key, answer ? (answer[key] ?? 0) : null);
      }),
    );
  }

  return {
    register(target) {
      const key = contentKey(target.author, target.permlink);
      if (asked.has(key)) return;
      asked.add(key);
      queued.set(key, target);
      if (!timer) {
        timer = true;
        schedule(() => void flush(), BATCH_DELAY_MS);
      }
    },
    get: (key) => counts.get(key),
    subscribe(key, listener) {
      const group = listeners.get(key) ?? new Set();
      group.add(listener);
      listeners.set(key, group);
      return () => group.delete(listener);
    },
  };
}

/** The real request (`/api/votes/counts`); null when it failed. */
export async function fetchVoteCounts(targets: { author: string; permlink: string }[]): Promise<VoteCounts | null> {
  const response = await fetch("/api/votes/counts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targets }),
  });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("counts" in body) || typeof body.counts !== "object" || body.counts === null) return null;
  return Object.fromEntries(Object.entries(body.counts).filter((entry): entry is [string, number] => Number.isInteger(entry[1]) && entry[1] >= 0));
}

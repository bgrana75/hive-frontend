import { MAX_VIEWER_ACCOUNTS, MAX_VIEWER_VOTE_TARGETS, type ViewerState } from "@/domain/viewer/viewer";

/**
 * The browser side of `/api/viewer/state`: everything the page's vote badges, Follow and Join
 * buttons ask for within a short window goes into one request (never one per card). A failed
 * request, or a part the server could not read, answers null: the caller shows "unknown".
 */

export interface ViewerStateQuery {
  votes?: { author: string; permlink: string }[];
  follows?: string[];
  communities?: string[];
  /** The unread notification count (the Alerts badge). */
  notifications?: boolean;
}

/** What one request asks the server: every list (maybe empty), and the unread count only when wanted. */
export type ViewerStateRequestBody = Required<Omit<ViewerStateQuery, "notifications">> & { notifications?: true };

export interface ViewerStateClientDeps {
  fetchState: (query: ViewerStateRequestBody) => Promise<ViewerState | null>;
  schedule?: (run: () => void, ms: number) => unknown;
}

/** Requests made within this time share one round trip. */
const BATCH_DELAY_MS = 50;

const NO_STATE: ViewerState = { votes: null, follows: null, communities: null };

export function createViewerStateClient({ fetchState, schedule = setTimeout }: ViewerStateClientDeps) {
  let queued: { query: ViewerStateQuery; resolve: (state: ViewerState) => void }[] = [];
  let timer = false;

  async function flush() {
    timer = false;
    const batch = queued;
    queued = [];
    const votes = new Map<string, { author: string; permlink: string }>();
    const follows = new Set<string>();
    const communities = new Set<string>();
    const notifications = batch.some(({ query }) => query.notifications);
    for (const { query } of batch) {
      for (const target of query.votes ?? []) votes.set(`${target.author}/${target.permlink}`, target);
      query.follows?.forEach((name) => follows.add(name));
      query.communities?.forEach((name) => communities.add(name));
    }
    const allVotes = [...votes.values()];
    const requests: ViewerStateRequestBody[] = [];
    for (let start = 0; start < Math.max(allVotes.length, 1); start += MAX_VIEWER_VOTE_TARGETS) {
      requests.push({
        votes: allVotes.slice(start, start + MAX_VIEWER_VOTE_TARGETS),
        follows: start === 0 ? [...follows].slice(0, MAX_VIEWER_ACCOUNTS) : [],
        communities: start === 0 ? [...communities].slice(0, MAX_VIEWER_ACCOUNTS) : [],
        ...(start === 0 && notifications ? { notifications: true as const } : {}),
      });
    }
    const answers = await Promise.all(requests.map((request) => fetchState(request).catch(() => null)));
    const merged: ViewerState = { ...NO_STATE };
    answers.forEach((answer, index) => {
      if (!answer) return;
      if (answer.votes) merged.votes = { ...(merged.votes ?? {}), ...answer.votes };
      if (index === 0) {
        merged.follows = answer.follows;
        merged.communities = answer.communities;
        if (notifications) merged.notifications = answer.notifications ?? null;
      }
    });
    for (const { resolve } of batch) resolve(merged);
  }

  return {
    request(query: ViewerStateQuery): Promise<ViewerState> {
      return new Promise((resolve) => {
        queued.push({ query, resolve });
        if (!timer) {
          timer = true;
          schedule(() => void flush(), BATCH_DELAY_MS);
        }
      });
    },
  };
}

export type ViewerStateClient = ReturnType<typeof createViewerStateClient>;

/** The real request. */
export async function fetchViewerState(query: ViewerStateRequestBody): Promise<ViewerState | null> {
  const response = await fetch("/api/viewer/state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(query),
    cache: "no-store",
  });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null && "votes" in body ? (body as ViewerState) : null;
}

import { MAX_VIEWER_ACCOUNTS, MAX_VIEWER_MUTE_AUTHORS, MAX_VIEWER_VOTE_TARGETS, type ViewerState } from "@/domain/viewer/viewer";

/**
 * The browser side of `/api/viewer/state`: everything the page's vote badges, Follow, Join, Save
 * and Reblog buttons and "Not interested" items ask for within a short window goes into one request (never one per card). A failed
 * request, or a part the server could not read, answers null: the caller shows "unknown".
 */

export interface ViewerStateQuery {
  votes?: { author: string; permlink: string }[];
  follows?: string[];
  communities?: string[];
  saves?: { author: string; permlink: string }[];
  /** Posts whose Reblog control is shown. */
  reblogs?: { author: string; permlink: string }[];
  /** Posts whose menu offers "Not interested". */
  notInterested?: { author: string; permlink: string }[];
  /** The unread notification count (the Alerts badge). */
  notifications?: boolean;
  /** The viewer's content choices (Settings → Content). */
  preferences?: boolean;
  /** Authors of comments and snaps shown: which the viewer mutes. */
  muted?: string[];
}

/** What one request asks the server: every list (maybe empty; reblogs, "Not interested" and mutes only when there are some), and the unread count and content choices only when wanted. */
export type ViewerStateRequestBody = Required<Omit<ViewerStateQuery, "notifications" | "preferences" | "reblogs" | "notInterested" | "muted">> & {
  reblogs?: { author: string; permlink: string }[];
  notInterested?: { author: string; permlink: string }[];
  muted?: string[];
  notifications?: true;
  preferences?: true;
};

export interface ViewerStateClientDeps {
  fetchState: (query: ViewerStateRequestBody) => Promise<ViewerState | null>;
  schedule?: (run: () => void, ms: number) => unknown;
}

/** Requests made within this time share one round trip. */
const BATCH_DELAY_MS = 50;

const NO_STATE: ViewerState = { votes: null, follows: null, communities: null, saves: null };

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
    const saves = new Map<string, { author: string; permlink: string }>();
    const reblogs = new Map<string, { author: string; permlink: string }>();
    const notInterested = new Map<string, { author: string; permlink: string }>();
    const muted = new Set<string>();
    const notifications = batch.some(({ query }) => query.notifications);
    const preferences = batch.some(({ query }) => query.preferences);
    for (const { query } of batch) {
      for (const target of query.votes ?? []) votes.set(`${target.author}/${target.permlink}`, target);
      for (const target of query.saves ?? []) saves.set(`${target.author}/${target.permlink}`, target);
      for (const target of query.reblogs ?? []) reblogs.set(`${target.author}/${target.permlink}`, target);
      for (const target of query.notInterested ?? []) notInterested.set(`${target.author}/${target.permlink}`, target);
      query.follows?.forEach((name) => follows.add(name));
      query.communities?.forEach((name) => communities.add(name));
      query.muted?.forEach((name) => muted.add(name));
    }
    // Split into as many requests as the largest part needs; nothing is dropped.
    const allVotes = [...votes.values()];
    const allSaves = [...saves.values()];
    const allReblogs = [...reblogs.values()];
    const allNotInterested = [...notInterested.values()];
    const allFollows = [...follows];
    const allCommunities = [...communities];
    const allMuted = [...muted];
    const count = Math.max(
      1,
      Math.ceil(allVotes.length / MAX_VIEWER_VOTE_TARGETS),
      Math.ceil(allSaves.length / MAX_VIEWER_VOTE_TARGETS),
      Math.ceil(allReblogs.length / MAX_VIEWER_VOTE_TARGETS),
      Math.ceil(allNotInterested.length / MAX_VIEWER_VOTE_TARGETS),
      Math.ceil(allFollows.length / MAX_VIEWER_ACCOUNTS),
      Math.ceil(allCommunities.length / MAX_VIEWER_ACCOUNTS),
      Math.ceil(allMuted.length / MAX_VIEWER_MUTE_AUTHORS),
    );
    // The unread count and the content choices are single values: they ride the first request only, never every chunk.
    const requests: ViewerStateRequestBody[] = Array.from({ length: count }, (_, index) => {
      const reblogChunk = allReblogs.slice(index * MAX_VIEWER_VOTE_TARGETS, (index + 1) * MAX_VIEWER_VOTE_TARGETS);
      const notInterestedChunk = allNotInterested.slice(index * MAX_VIEWER_VOTE_TARGETS, (index + 1) * MAX_VIEWER_VOTE_TARGETS);
      const mutedChunk = allMuted.slice(index * MAX_VIEWER_MUTE_AUTHORS, (index + 1) * MAX_VIEWER_MUTE_AUTHORS);
      return {
        votes: allVotes.slice(index * MAX_VIEWER_VOTE_TARGETS, (index + 1) * MAX_VIEWER_VOTE_TARGETS),
        follows: allFollows.slice(index * MAX_VIEWER_ACCOUNTS, (index + 1) * MAX_VIEWER_ACCOUNTS),
        communities: allCommunities.slice(index * MAX_VIEWER_ACCOUNTS, (index + 1) * MAX_VIEWER_ACCOUNTS),
        saves: allSaves.slice(index * MAX_VIEWER_VOTE_TARGETS, (index + 1) * MAX_VIEWER_VOTE_TARGETS),
        ...(reblogChunk.length > 0 ? { reblogs: reblogChunk } : {}),
        ...(notInterestedChunk.length > 0 ? { notInterested: notInterestedChunk } : {}),
        ...(mutedChunk.length > 0 ? { muted: mutedChunk } : {}),
        ...(index === 0 && notifications ? { notifications: true as const } : {}),
        ...(index === 0 && preferences ? { preferences: true as const } : {}),
      };
    });
    const answers = await Promise.all(requests.map((request) => fetchState(request).catch(() => null)));
    // A part is known when some request answered it; a request that failed leaves its own targets out.
    const merge = <T>(current: Record<string, T> | null, next: Record<string, T> | null) => (next ? { ...(current ?? {}), ...next } : current);
    const merged: ViewerState = { ...NO_STATE };
    for (const answer of answers) {
      if (!answer) continue;
      merged.votes = merge(merged.votes, answer.votes);
      merged.follows = merge(merged.follows, answer.follows);
      merged.communities = merge(merged.communities, answer.communities);
      merged.saves = merge(merged.saves ?? null, answer.saves ?? null);
      merged.reblogs = merge(merged.reblogs ?? null, answer.reblogs ?? null);
      merged.notInterested = merge(merged.notInterested ?? null, answer.notInterested ?? null);
      merged.muted = merge(merged.muted ?? null, answer.muted ?? null);
    }
    // Asked only in the first request: its answer, or null (unknown) when that request failed.
    if (notifications) merged.notifications = answers[0]?.notifications ?? null;
    if (preferences) merged.preferences = answers[0]?.preferences ?? null;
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

"use client";

import { useLocale } from "next-intl";
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useSession } from "@/components/auth/session-provider";
import {
  createJoinedCommunitiesStore,
  fetchJoinedCommunities,
  type JoinedCommunities,
  type JoinedCommunitiesStore,
  type JoinedCommunitiesStoreDeps,
} from "@/components/community/joined-communities-store";
import { createUnreadStore, type UnreadStore } from "@/components/notification/unread-store";
import { createVoteCountStore, fetchVoteCounts, type VoteCountStore, type VoteCountStoreDeps } from "@/components/vote/vote-count-store";
import { createVoteStore, type VoteContext, type VoteSender, type VoteStore, type VoteStoreDeps } from "@/components/vote/vote-store";
import { saveBookmark } from "@/domain/bookmark/bookmark.actions";
import { markNotInterested } from "@/domain/not-interested/not-interested.actions";
import { DEFAULT_CONTENT_PREFERENCES, type ContentPreferences } from "@/domain/content/content-preference";
import { contentKey, formatPayout, parseContentKey } from "@/domain/content/content";
import { submitPostingAction } from "@/domain/signing/posting.chain";
import { shownVoteCount } from "@/domain/vote/vote";
import { loadVoteContext, saveVotePreferences } from "@/domain/vote/vote.actions";
import { displayedVote, newVoteItem } from "@/domain/vote/vote-state";
import { shownToggle } from "@/lib/optimistic-toggle";

import { createContentPreferenceStore, type ContentPreferenceStore } from "./content-preference-store";
import { createFlagStore, flagKey, type FlagKind, type FlagSender, type FlagStore, type FlagStoreDeps } from "./flag-store";
import { usePostingError } from "./use-posting-error";
import { createMutedAuthorStore, type MutedAuthorStore } from "./muted-author-store";
import { createViewerStateClient, fetchViewerState, type ViewerStateClientDeps } from "./viewer-state-client";

/**
 * The page's posting state besides likes (which have their own store): the vote badges, the
 * Follow / Join / Save / Reblog buttons and the viewer's content choices, over ONE batched viewer-state client, wired to the one posting switch
 * (`submitPostingAction`) and the shared error messages. Follows the session. Mounted once in the
 * root layout; `deps` replaces the wiring in tests.
 */

interface PostingStores {
  votes: VoteStore;
  voteCounts: VoteCountStore;
  flags: FlagStore;
  joined: JoinedCommunitiesStore;
  unread: UnreadStore;
  preferences: ContentPreferenceStore;
  muted: MutedAuthorStore;
}

const PostingContext = createContext<PostingStores | null>(null);

export type PostingDeps = {
  fetchState?: ViewerStateClientDeps["fetchState"];
  vote?: Partial<VoteStoreDeps>;
  flag?: Partial<FlagStoreDeps>;
  joined?: Partial<JoinedCommunitiesStoreDeps>;
  fetchUnread?: () => Promise<number | null>;
  /** The viewer's content choices (Settings → Content). */
  fetchPreferences?: () => Promise<ContentPreferences | null>;
  /** The public vote counts (`/api/votes/counts`). */
  fetchVoteCounts?: VoteCountStoreDeps["fetchCounts"];
  schedule?: (run: () => void, ms: number) => unknown;
};

export function PostingProvider({ children, deps = {} }: { children: ReactNode; deps?: PostingDeps }) {
  const session = useSession();
  const showError = usePostingError();
  const [stores] = useState<PostingStores>(() => {
    const viewer = createViewerStateClient({ fetchState: deps.fetchState ?? fetchViewerState, schedule: deps.schedule });
    const joined = createJoinedCommunitiesStore({ fetchJoined: fetchJoinedCommunities, ...deps.joined });
    return {
      joined,
      voteCounts: createVoteCountStore({ fetchCounts: deps.fetchVoteCounts ?? fetchVoteCounts, schedule: deps.schedule }),
      preferences: createContentPreferenceStore({
        fetchPreferences: deps.fetchPreferences ?? (async () => (await viewer.request({ preferences: true })).preferences ?? null),
      }),
      muted: createMutedAuthorStore({ fetchMuted: async (names) => (await viewer.request({ muted: names })).muted ?? null }),
      unread: createUnreadStore({ fetchUnread: deps.fetchUnread ?? (async () => (await viewer.request({ notifications: true })).notifications ?? null) }),
      votes: createVoteStore({
        fetchVotes: async (targets) => (await viewer.request({ votes: targets })).votes,
        loadContext: async () => {
          const result = await loadVoteContext();
          return result.success ? result.data : null;
        },
        send: (sender, input) => submitPostingAction(sender, "vote", input),
        savePreferences: (preferences) => saveVotePreferences(preferences),
        onError: (error) => showError(error, "vote"),
        schedule: deps.schedule,
        ...deps.vote,
      }),
      flags: createFlagStore({
        fetchFlags: async ({ follows, communities, saves, reblogs, notInterested = [] }) => {
          const state = await viewer.request({
            follows,
            communities,
            saves: saves.map(parseContentKey),
            reblogs: reblogs.map(parseContentKey),
            notInterested: notInterested.map(parseContentKey),
          });
          return {
            follows: state.follows,
            communities: state.communities,
            saves: state.saves ?? null,
            reblogs: state.reblogs ?? null,
            notInterested: state.notInterested ?? null,
          };
        },
        send: async (sender, kind, target, on) => {
          if (kind === "save" || kind === "notInterested") {
            // Not chain actions: our database, through their own Server Actions.
            const result =
              kind === "save"
                ? await saveBookmark({ ...parseContentKey(target), saved: on })
                : await markNotInterested({ ...parseContentKey(target), notInterested: on });
            return result.success ? { ok: true } : { ok: false, error: result.error === "rate-limited" ? "rate-limited" : "failed" };
          }
          if (kind === "follow") return submitPostingAction(sender, "follow", { following: target, follow: on });
          if (kind === "reblog") return submitPostingAction(sender, "reblog", { ...parseContentKey(target), reblog: on });
          const result = await submitPostingAction(sender, "community", { community: target, subscribe: on });
          // The server recorded the join or leave as pending, so a fresh read already includes it.
          if (result.ok) joined.refresh();
          return result;
        },
        onError: (error, kind) => showError(error, kind),
        schedule: deps.schedule,
        ...deps.flag,
      }),
    };
  });
  useEffect(() => {
    if (session === undefined) return;
    const sender = session ? { account: session.account, signing: session.signing } : null;
    stores.votes.setSender(sender);
    stores.flags.setSender(sender);
    stores.joined.setAccount(sender?.account ?? null);
    stores.unread.setAccount(sender?.account ?? null);
    stores.preferences.setAccount(sender?.account ?? null);
    stores.muted.setAccount(sender?.account ?? null);
  }, [session, stores]);
  return <PostingContext value={stores}>{children}</PostingContext>;
}

function usePostingStores(): PostingStores {
  const stores = useContext(PostingContext);
  if (!stores) throw new Error("posting hooks need a PostingProvider");
  return stores;
}

/** The viewer's vote context (voting power, starting weights) once loaded, and a way to load it. */
export function useVoteContext(): { context: VoteContext | null; ensure: () => Promise<VoteContext>; setPreferences: VoteStore["setPreferences"] } {
  const { votes } = usePostingStores();
  const context = useSyncExternalStore(votes.subscribeContext, votes.context, () => null);
  return { context, ensure: votes.ensureContext, setPreferences: votes.setPreferences };
}

/**
 * A vote badge wired to the store: the viewer's vote (optimistic, then their real state), the
 * payout with the estimate of their own vote, the vote count (live, plus the viewer's own change;
 * null while unknown) and `vote(weight)`.
 */
export function useVote(target: { author: string; permlink: string }, basePayout: number) {
  const { votes, voteCounts } = usePostingStores();
  const locale = useLocale();
  const { author, permlink } = target;
  const key = contentKey(author, permlink);
  useEffect(() => votes.register({ author, permlink }, basePayout), [votes, author, permlink, basePayout]);
  useEffect(() => voteCounts.register({ author, permlink }), [voteCounts, author, permlink]);
  const item = useSyncExternalStore(
    (listener) => votes.subscribe(key, listener),
    () => votes.get(key),
    () => undefined,
  );
  const liveCount = useSyncExternalStore(
    (listener) => voteCounts.subscribe(key, listener),
    () => voteCounts.get(key),
    () => undefined,
  );
  const shown = displayedVote(item ?? newVoteItem(target, basePayout));
  return {
    ...shown,
    count: shownVoteCount(liveCount, shown.countDelta),
    amount: formatPayout(BigInt(Math.round(shown.payout)), locale),
    pending: item?.phase === "sending",
    vote: (weight: number, sender: VoteSender) => votes.vote(key, weight, sender),
  };
}

/** The communities the viewer joined: undefined while unknown, null when none can be shown (logged out). */
export function useJoinedCommunities(): JoinedCommunities {
  const { joined } = usePostingStores();
  return useSyncExternalStore(joined.subscribe, joined.get, () => undefined);
}

/**
 * A Follow, Join, Save or Reblog button wired to the store (Save and Reblog: target
 * `contentKey(author, permlink)`). `known`: what the viewer's state said (null while unknown).
 */
export function useFlag(kind: FlagKind, target: string) {
  const { flags } = usePostingStores();
  const key = flagKey(kind, target);
  useEffect(() => flags.register(kind, target), [flags, kind, target]);
  const item = useSyncExternalStore(
    (listener) => flags.subscribe(key, listener),
    () => flags.get(key),
    () => undefined,
  );
  return {
    on: item ? shownToggle(item) : false,
    known: item?.known ?? null,
    pending: item?.phase === "sending",
    toggle: (sender: FlagSender) => flags.toggle(kind, target, sender),
  };
}

/**
 * The viewer's unread notification count for the Alerts badges (undefined while unknown, null when
 * there is none to show), and the ways to change it.
 */
export function useUnreadNotifications(): { count: number | null | undefined; refresh: () => void; clear: () => void } {
  const { unread } = usePostingStores();
  useEffect(() => unread.ensure(), [unread]);
  const count = useSyncExternalStore(unread.subscribe, unread.get, () => undefined);
  return { count, refresh: unread.refresh, clear: unread.clear };
}

/**
 * The viewer's content choices (Settings → Content): the defaults while unknown and logged out;
 * `known` once read (or logged out); `confirmed` when they are the account's stored choices, not
 * defaults after a failed read; `update` after Settings saved a change.
 */
export function useContentPreferences(): {
  preferences: ContentPreferences;
  known: boolean;
  confirmed: boolean;
  update: ContentPreferenceStore["update"];
} {
  const { preferences } = usePostingStores();
  useEffect(() => preferences.ensure(), [preferences]);
  const value = useSyncExternalStore(preferences.subscribe, preferences.get, () => undefined);
  return { preferences: value ?? DEFAULT_CONTENT_PREFERENCES, known: value !== undefined, confirmed: value !== undefined && preferences.confirmed(), update: preferences.update };
}

/**
 * Whether the viewer mutes an author (own mutes or a followed mute list), for the comments and snaps
 * `authors` names: asked once through the viewer batch. Logged out, and until answered: nobody.
 */
export function useMutedAuthors(authors: readonly string[]): (author: string) => boolean {
  const { muted } = usePostingStores();
  const key = [...new Set(authors)].sort().join(",");
  useEffect(() => {
    if (key) muted.ensure(key.split(","));
  }, [muted, key]);
  useSyncExternalStore(muted.subscribe, muted.version, () => 0);
  return muted.isMuted;
}

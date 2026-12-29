"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useTransition } from "react";

import { useContentPreferences, useMutedAuthors } from "@/components/content/posting-provider";
import { FreshPill } from "@/components/list/fresh-pill";
import { uniqueItems } from "@/components/list/unique-items";
import { useArrivals } from "@/components/list/use-arrivals";
import { useFreshList } from "@/components/list/use-fresh-list";
import { useRememberedState } from "@/components/list/use-remembered-state";
import { EmptyState } from "@/components/ui/empty";
import type { LoadOutcome } from "@/components/list/use-auto-load";
import { loadOutcomeOf } from "@/components/list/use-paged-list";
import { LoadMore } from "@/components/ui/load-more";
import { toast } from "@/components/ui/toast";
import { contentKey } from "@/domain/content/content";
import { SNAP_COMPOSE_CONTAINER } from "@/config/snaps";
import { NO_SNAP_FILTER, SNAP_APPS, snapFilterParams, snapMatchesFilter, type SnapFilter, type SnapTimelinePage } from "@/domain/snap/snap";
import { loadMoreAuthorSnaps, loadMoreSnaps } from "@/domain/snap/snap.actions";

import { FoldedSnap } from "./folded-snap";
import { SnapCard } from "./snap-card";
import { SnapList } from "./snap-list";
import { useSnapCompose } from "./snap-compose-provider";

/**
 * The snaps timeline: the viewer's own new snaps first (until the timeline contains them), then
 * the snaps, then "Load more" until the end. Later pages come from a Server Action reading the
 * same cached DAL; a snap already shown is not repeated. With `author`, one account's snaps (their
 * profile's Snaps tab): the same cards, later pages from that author's list, no pending snaps.
 * With `filter`, the timeline narrowed to one app and/or community (later pages under the same
 * filter; the viewer's new snaps only where they belong); `communityTitle` names the community
 * in the empty state.
 *
 * The first page is the shared public one, without automated accounts' snaps. A viewer who turned
 * "Hide automated comments and snaps" off (Settings → Content, read through the viewer batch) gets
 * the timeline's other public variant once their setting is known: its first page replaces the
 * shared one, and Load more continues in it. Profiles show every snap of their author anyway.
 */
export function SnapTimeline({
  initialPage,
  author,
  filter = NO_SNAP_FILTER,
  communityTitle = null,
}: {
  initialPage: SnapTimelinePage;
  author?: string;
  filter?: SnapFilter;
  communityTitle?: string | null;
}) {
  const t = useTranslations("Snaps");
  const freshText = useTranslations("Fresh");
  const composeContext = useSnapCompose();
  // The viewer's new snaps (in SNAP_COMPOSE_CONTAINER, naming their chosen community or none) show
  // only where they belong: never on a profile, and under a filter only when they match it.
  const compose = author ? null : composeContext;
  const { preferences, known } = useContentPreferences();
  const hideAutomated = Boolean(author) || !known || preferences.hideAutomated;
  const { container, community } = filter;
  // The pages shown and whether they hide automated accounts' snaps (the server's page does): a
  // remembered list, so going back to the timeline brings back what was loaded.
  const [timeline, setTimeline, { restored }] = useRememberedState<{ hideAutomated: boolean; pages: SnapTimelinePage[] }>(
    `snaps:${author ?? "*"}:${container ?? "*"}:${community ?? "*"}`,
    { hideAutomated: true, pages: [initialPage] },
    { pages: (shown) => shown.pages.length },
  );
  // Back to hiding (rare: the setting changed in another tab): the shared page again, at once.
  const shown = hideAutomated && !timeline.hideAutomated ? { hideAutomated: true, pages: [initialPage] } : timeline;
  const pages = shown.pages;
  const [loading, startLoading] = useTransition();
  const nextCursor = pages[pages.length - 1].nextCursor;

  useEffect(() => {
    if (hideAutomated || !timeline.hideAutomated) return;
    let current = true;
    void loadMoreSnaps(null, snapFilterParams({ container, community }), false).then((result) => {
      // Not switched when it fails: the shared page stays, which is the default anyway.
      if (current && result.success && result.data) setTimeline({ hideAutomated: false, pages: [result.data] });
    });
    return () => {
      current = false;
    };
  }, [hideAutomated, timeline.hideAutomated, container, community, setTimeline]);

  const items = uniqueItems(pages, (page) => page.snaps, (snap) => contentKey(snap.author.name, snap.permlink)).map(({ item, page }) => ({
    snap: item,
    reference: page.asOf,
  }));
  const seen = new Set(items.map(({ snap }) => contentKey(snap.author.name, snap.permlink)));
  const pending = (compose?.pending ?? []).filter(
    ({ snap, community: named }) =>
      snapMatchesFilter({ container: SNAP_COMPOSE_CONTAINER, community: named }, filter) && !seen.has(contentKey(snap.author.name, snap.permlink)),
  );

  // New rows arrive softly (Load more, a filter's first page); a timeline shown from memory does not.
  const listRef = useRef<HTMLDivElement>(null);
  useArrivals(
    listRef,
    items.map(({ snap }) => contentKey(snap.author.name, snap.permlink)),
    restored,
  );

  // "New snaps" on the timeline (not a profile's tab): in the variant the reader sees; the fresh
  // page replaces every page, as Load more continues in that variant.
  const { fresh, loading: freshLoading, showFresh } = useFreshList<SnapTimelinePage>({
    list: author ? null : { kind: "snaps", ...snapFilterParams(filter), hideAutomated: shown.hideAutomated },
    known: {
      keys: new Set(items.map(({ snap }) => contentKey(snap.author.name, snap.permlink))),
      first: items[0] ? contentKey(items[0].snap.author.name, items[0].snap.permlink) : null,
      asOf: pages[0].asOf,
    },
    onFresh: (page) => setTimeline({ hideAutomated: shown.hideAutomated, pages: [page] }, { fresh: true }),
    errorMessage: freshText("error"),
  });

  // Snaps by accounts the viewer mutes fold in place; a profile's own Snaps tab shows its author anyway.
  const isMuted = useMutedAuthors(author ? [] : items.map(({ snap }) => snap.author.name));
  if (items.length === 0 && pending.length === 0) {
    if (author) return <EmptyState title={t("empty.author.title")} description={t("empty.author.description", { name: author })} />;
    if (filter.community !== null) {
      const community = communityTitle ?? filter.community;
      return filter.container !== null ? (
        <EmptyState
          title={t("empty.communityApp.title", { community, app: SNAP_APPS[filter.container]?.name ?? filter.container })}
          description={t("empty.community.description")}
        />
      ) : (
        <EmptyState title={t("empty.community.title", { community })} description={t("empty.community.description")} />
      );
    }
    if (filter.container !== null) {
      return (
        <EmptyState
          title={t("empty.app.title", { app: SNAP_APPS[filter.container]?.name ?? filter.container })}
          description={t("empty.app.description")}
        />
      );
    }
    return <EmptyState title={t("empty.title")} description={t("empty.description")} />;
  }

  const loadMore = (): Promise<LoadOutcome> => {
    if (nextCursor === null) return Promise.resolve("loaded");
    return new Promise((resolve) => {
      startLoading(async () => {
        const result = author ? await loadMoreAuthorSnaps(author, nextCursor) : await loadMoreSnaps(nextCursor, snapFilterParams(filter), shown.hideAutomated);
        const page = result.data;
        if (result.success && page) setTimeline({ hideAutomated: shown.hideAutomated, pages: [...shown.pages, page] });
        else toast.error(t("loadMoreError"));
        resolve(loadOutcomeOf(result));
      });
    });
  };

  return (
    <div ref={listRef}>
      {/* Outside the column, so the pill takes no gap and nothing moves when it appears. */}
      <FreshPill fresh={fresh} kind="snaps" loading={freshLoading} onPress={() => void showFresh()} />
      <div className="flex flex-col gap-3.5">
        <SnapList>
          {pending.map(({ snap, text, status }) => (
            <SnapCard key={snap.id} snap={snap} reference={snap.createdAt} pending={{ status, text }} />
          ))}
          {items.map(({ snap, reference }) => (
            <div key={snap.id} data-arrival={contentKey(snap.author.name, snap.permlink)}>
              {!author && isMuted(snap.author.name) ? <FoldedSnap snap={snap} reference={reference} /> : <SnapCard snap={snap} reference={reference} />}
            </div>
          ))}
        </SnapList>
        <LoadMore onLoadMore={loadMore} loading={loading} done={nextCursor === null} />
      </div>
    </div>
  );
}

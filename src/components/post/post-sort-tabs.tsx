"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";

import type { ControlSize } from "@/components/ui/control";
import { LinkTabs } from "@/components/ui/nav";
import { Separator } from "@/components/ui/separator";
import { PostViewSwitch } from "./post-view-switch";
import { routes } from "@/config/routes";
import { NEW_USERS_WINDOWS, parseNewUsersWindow, type NewUsersWindow } from "@/domain/feed/new-users";
import { ALL_POSTS, feedTabsOf, isPostSort, parseFeedTab, scopeWithQuery, VIDEO_SOURCES, type FeedTab, type PostScope, type VideoSource } from "@/domain/post/post";

/**
 * The tabs above a posts feed: Hot / New on every scope (home, a community, a topic), plus
 * Following, For you and New users on home (`feedTabsOf`). The choice lives in the URL
 * (`?sort=new`), so the tabs are links: shareable, the back button works, and a press shows at once.
 * Following and For you are shown logged out too; their panels then invite the user to log in. The
 * left navigation's "For you" links to the same tab. `sort` null: none selected.
 */
/** `size` sm: the sorts as a secondary control, beside a page's primary view switch (the Videos section). */
/** The current sort wears the section's accent (`tone="section"`), except on the Videos view, which has its own look. */
export function PostSortTabs({ sort, scope = ALL_POSTS, size = "md" }: { sort: FeedTab | null; scope?: PostScope; size?: ControlSize }) {
  const t = useTranslations("Feed");
  const tabs = feedTabsOf(scope).map((value) => ({ value, href: routes.scopedFeed(scope, value), label: t(`sorts.${value}`) }));
  return <LinkTabs label={t("sortLabel")} tabs={tabs} current={sort} size={size} tone={scope.kind === "videos" ? "neutral" : "section"} />;
}

/** The New users tab's account-age choice (month, 3 months, 6 months), in the URL (`routes.newUsersFeed`). */
export function NewUsersWindowTabs({ window }: { window: NewUsersWindow }) {
  const t = useTranslations("Feed.newUsers");
  const tabs = NEW_USERS_WINDOWS.map((value) => ({ value, href: routes.newUsersFeed(value), label: t(`windows.${value}`) }));
  return <LinkTabs label={t("windowLabel")} tabs={tabs} current={window} />;
}

/** The Videos view's filter (every video, 3Speak only), in the URL (`routes.videos`), keeping the sort. */
export function VideoSourceTabs({ source, sort }: { source: VideoSource; sort: FeedTab | null }) {
  const t = useTranslations("Videos");
  const kept = sort !== null && isPostSort(sort) ? sort : undefined;
  const tabs = VIDEO_SOURCES.map((value) => ({ value, href: routes.videos({ sort: kept, source: value }), label: t(`sources.${value}`) }));
  return <LinkTabs label={t("sourceLabel")} tabs={tabs} current={source} size="sm" />;
}

/**
 * A feed's tab rows, read from the URL in the browser: the sorts, on New users its windows, on the
 * Videos view its filter (the scope then takes `?source=` from the URL: `scopeWithQuery`). They
 * sit above the list's QueryBoundary, so a press moves the selection when the URL changes while the
 * list below shows its skeleton, instead of waiting for the server to name the tab. Before the URL
 * is known (the prerendered shell) the sorts show with none selected.
 *
 * `lead`: a page's primary view switch, put first in the same row (the Videos section's Videos /
 * Shorts); the sorts then become the secondary, smaller control after a divider. At the row's end:
 * the Videos view's source filter, or on every other posts feed the Card / Compact view switch.
 */
export function FeedTabRows({ scope, lead }: { scope: PostScope; lead?: ReactNode }) {
  return (
    <Suspense fallback={<SortRow sort={null} scope={scope} lead={lead}>{scope.kind === "videos" ? null : <PostViewSwitch />}</SortRow>}>
      <FeedTabRowsFromUrl scope={scope} lead={lead} />
    </Suspense>
  );
}

function FeedTabRowsFromUrl({ scope: base, lead }: { scope: PostScope; lead?: ReactNode }) {
  const params = useSearchParams();
  const scope = scopeWithQuery(base, { source: params.get("source") });
  const sort = parseFeedTab(scope, params.get("sort"));
  return (
    <>
      <SortRow sort={sort} scope={scope} lead={lead}>
        {scope.kind === "videos" ? <VideoSourceTabs source={scope.source} sort={sort} /> : <PostViewSwitch />}
      </SortRow>
      {sort === "new-users" ? (
        <div className="px-3 sm:px-0">
          <NewUsersWindowTabs window={parseNewUsersWindow(params.get("joined"))} />
        </div>
      ) : null}
    </>
  );
}

/**
 * ONE row: the page's view switch when it has one (`lead`, primary) and a divider, the sorts, and a
 * filter at the end when the feed has one (the Videos view's source, as the Snaps timeline lays out
 * its order and filters). On a phone it wraps to a second line; the divider is left out there.
 */
function SortRow({ sort, scope, lead, children }: { sort: FeedTab | null; scope: PostScope; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 pt-2.5 sm:p-0">
      {lead ? (
        <>
          {lead}
          <span className="hidden self-stretch py-2 sm:flex">
            <Separator orientation="vertical" />
          </span>
        </>
      ) : null}
      <PostSortTabs sort={sort} scope={scope} size={lead ? "sm" : "md"} />
      {children ? <div className="ml-auto">{children}</div> : null}
    </div>
  );
}

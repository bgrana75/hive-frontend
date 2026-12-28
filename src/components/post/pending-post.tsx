"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition, type ReactNode } from "react";

import { RenderedBody } from "@/components/content/rendered-body";
import { TopicTags } from "@/components/topic/topic-tags";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SpinnerIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { SITE } from "@/config/site";
import { toCommunityRef } from "@/domain/community/community";
import { previewBody } from "@/domain/content/content.actions";
import { PUBLISH_POLL_MS, PUBLISH_SLOW_AFTER_MS, type PendingPost } from "@/domain/post/post-publish";
import { checkPostPublished } from "@/domain/post/post-publish.actions";
import { toTopicRef } from "@/domain/post/topic";
import { toUserRef } from "@/domain/user/user";

import { settlePendingPost, usePendingPost } from "./pending-post-store";
import { PostMeta } from "./post-meta";
import { PageTitle } from "@/components/shell/page-title";

/**
 * The author's own view of a post they just sent, until HafSQL has it (the same idea as a pending
 * comment: shown at once, marked as on its way, replaced by the real thing). The post page renders
 * its content through this switch:
 * - `missing` (the page found no post: the chain or HafSQL has not caught up): the pending post
 *   when this tab just sent one to this URL, else `children` (the "not found" notice). Never a
 *   "not found" right after posting.
 * - `found` (the page has the post): `children`; while an EDIT sent from this tab is not on chain
 *   yet, the edited version instead, so the author never sees their old text as if the edit failed.
 * Meanwhile it asks the server every few seconds (`checkPostPublished`); once the chain has the
 * post as sent, the server refreshes its mirror and cache and the page re-renders with it.
 */
export function PendingPostSwitch({ url, state, children }: { url?: string; state: "missing" | "found"; children: ReactNode }) {
  const pathname = usePathname();
  const key = url ?? pathname;
  const pending = usePendingPost(key);
  const stale = pending !== null && state === "found" && pending.mode === "create";

  useEffect(() => {
    // The page has the new post: the pending copy (and the draft it was written in) has done its job.
    if (stale) settlePendingPost(key);
  }, [stale, key]);

  // The tab says what is on its way, not the server's "Post not found" (or the old title of an edit).
  const pendingTitle = pending === null || stale ? null : pending.title;
  usePendingTabTitle(pendingTitle);

  if (pending === null || stale) return children;
  return <PendingPostCard url={key} pending={pending} />;
}

/**
 * While `title` is set: the tab's title is the pending post's, marked as publishing; restored after.
 * The page's own metadata ("Post not found") is written into <head> again after hydration, so the
 * title is re-applied whenever <head> changes (only when it differs: no loop).
 */
function usePendingTabTitle(title: string | null) {
  const t = useTranslations();
  const wanted = title === null ? null : t("Metadata.titleTemplate", { siteName: SITE.name }).replace("%s", t("PendingPost.tabTitle", { title }));
  useEffect(() => {
    if (wanted === null) return;
    const before = document.title;
    const apply = () => {
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = before;
    };
  }, [wanted]);
}

/** `watch={false}` only shows it (the /dev/ui demo); the post page always watches. */
export function PendingPostCard({ url, pending, watch = true }: { url: string; pending: PendingPost; watch?: boolean }) {
  const t = useTranslations("PendingPost");
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [published, setPublished] = useState(false);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Ask until the chain has it (then re-render the page with the real post), and say when it is slow.
  useEffect(() => {
    if (published || !watch) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const result = await checkPostPublished(pending.permlink, pending.digest).catch(() => null);
      if (!live) return;
      if (result?.success && result.data.published) {
        setPublished(true);
        startRefresh(() => router.refresh());
        return;
      }
      setSlow(Date.now() - pending.sentAt > PUBLISH_SLOW_AFTER_MS);
      timer = setTimeout(tick, PUBLISH_POLL_MS);
    };
    timer = setTimeout(tick, attempt === 0 ? PUBLISH_POLL_MS : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pending, published, attempt, router, watch]);

  // The refreshed page has the post: forget the pending copy and its draft.
  useEffect(() => {
    if (published && !refreshing) settlePendingPost(url);
  }, [published, refreshing, url]);

  const html = usePreview(pending.body);
  const sentAt = new Date(pending.sentAt).toISOString();
  const community = pending.community ? toCommunityRef(pending.community.name, pending.community.title) : null;
  const topic = community === null && pending.tags[0] ? toTopicRef(pending.tags[0]) : null;

  return (
    <Card as="article" padding="lg" flushOnPhone aria-labelledby="post-title" aria-busy data-slot="pending-post">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <PostMeta post={{ community, topic, author: toUserRef(pending.author), createdAt: sentAt }} reference={sentAt} />
        </div>
        <Badge variant="outline">{t("label")}</Badge>
      </div>
      <div role="status" className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">
        <SpinnerIcon aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin" />
        <span className="flex flex-col gap-1">
          <span className="font-medium text-foreground">{t(`sending.${pending.mode}`)}</span>
          <span>{slow ? t("slow") : t("waiting")}</span>
        </span>
        {slow ? (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setAttempt((count) => count + 1)}>
            {t("checkNow")}
          </Button>
        ) : null}
      </div>
      <PageTitle id="post-title">
        {pending.title}
      </PageTitle>
      <TopicTags tags={pending.tags.map(toTopicRef)} />
      <div className="pt-1.5">
        {html === null ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ) : (
          <RenderedBody html={html} variant="post" />
        )}
      </div>
    </Card>
  );
}

/** The body rendered by THE content renderer (the composer's preview action), or null while it loads. */
function usePreview(body: string): string | null {
  const [html, setHtml] = useState<{ body: string; html: string } | null>(null);
  useEffect(() => {
    let live = true;
    void previewBody(body, "post").then((result) => {
      if (live && result.success) setHtml({ body, html: result.data.html });
    });
    return () => {
      live = false;
    };
  }, [body]);
  return html?.body === body ? html.html : null;
}

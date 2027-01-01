"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { BrowserCommentThread } from "@/components/comment/browser-comment-thread";
import { NotBuiltNotice } from "@/components/shell/not-built-notice";
import { useDocumentTitle } from "@/components/shell/use-document-title";
import { parseCommentSort, type CommentSort } from "@/domain/comment/comment";
import { routeTargetOf } from "@/domain/existence/existence";
import { withoutLocale } from "@/i18n/locales";

import { PermalinkView } from "./permalink-view";
import { PostPageSkeleton } from "./post-page-skeleton";

type Key = { author: string; permlink: string };

/**
 * A permalink read by the reader's browser from public Hive API nodes (docs/HAFSQL_NOTES.md §20):
 * the post page's main column when our mirror does not hold it, and the whole of the shell route.
 * The same DTOs (src/client-chain) in the same `PermalinkView`; "not found" is decided here, from
 * the nodes' answer. Without `target` (the shell route), the key and sort come from the address bar.
 */
export function BrowserPermalink({ target }: { target?: Key & { sort: CommentSort } }) {
  const fromAddress = useAddressTarget(target === undefined);
  const key = target ?? fromAddress;
  if (key === undefined) return <PostPageSkeleton />;
  if (key === null) return <NotBuiltNotice feature="postNotFound" />;
  return <PermalinkRead author={key.author} permlink={key.permlink} sort={key.sort} />;
}

function PermalinkRead({ author, permlink, sort }: Key & { sort: CommentSort }) {
  const permalink = useChainRead(`${author}/${permlink}`, async () => {
    const { readPermalink } = await import("@/client-chain/reads");
    return readPermalink(author, permlink);
  });
  const snaps = useTranslations("Snaps");
  const found = permalink.status === "found" ? permalink.value : null;
  useDocumentTitle(found === null ? null : found.kind === "post" ? found.page.post.title : snaps("detail.title", { name: found.page.snap.author.name }));
  if (permalink.status === "loading") return <PostPageSkeleton />;
  if (permalink.status === "failed") return <ChainReadFailed retry={permalink.retry} />;
  if (permalink.status === "missing") return <NotBuiltNotice feature="postNotFound" />;
  return (
    <PermalinkView
      permalink={permalink.value}
      sort={sort}
      thread={({ anchor, sort: order, focus }) => <BrowserCommentThread anchor={anchor} sort={order} focus={focus} />}
    />
  );
}

/** The post in the address bar (the shell route is rewritten, so its own path names nothing): undefined before the first effect, null when it names no post. */
function useAddressTarget(enabled: boolean): (Key & { sort: CommentSort }) | null | undefined {
  const [target, setTarget] = useState<(Key & { sort: CommentSort }) | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    const found = routeTargetOf(withoutLocale(window.location.pathname));
    const sort = parseCommentSort(new URLSearchParams(window.location.search).get("sort"));
    // Read once, after hydration: the prerendered shell knows no address.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(found?.kind === "post" ? { author: found.author, permlink: found.permlink, sort } : null);
  }, [enabled]);
  return target;
}

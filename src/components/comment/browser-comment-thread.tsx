"use client";

import { useTranslations } from "next-intl";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { EmptyState } from "@/components/ui/empty";
import type { CommentSort } from "@/domain/comment/comment";
import { commentPageOf } from "@/domain/comment/comment-map";

import { CommentThreadSkeleton } from "./comment-thread-skeleton";
import { CommentThreadView } from "./comment-thread-view";

/**
 * The thread under `anchor` as the reader's browser reads it from public Hive API nodes
 * (src/client-chain, docs/HAFSQL_NOTES.md §20): the same tree and pages the server would give
 * (`commentPageOf`), shown by the one `CommentThreadView`, which pages the tree already read.
 */
export function BrowserCommentThread({
  anchor,
  sort,
  focus,
}: {
  anchor: { author: string; permlink: string };
  sort: CommentSort;
  focus: { key: string; postUrl: string } | null;
}) {
  const t = useTranslations("Comments");
  const thread = useChainRead(`${anchor.author}/${anchor.permlink}`, async () => {
    const { readCommentTree } = await import("@/client-chain/reads");
    return readCommentTree(anchor.author, anchor.permlink);
  });
  if (thread.status === "loading") return <CommentThreadSkeleton />;
  if (thread.status === "failed") return <ChainReadFailed retry={thread.retry} />;
  if (thread.status === "missing") return <EmptyState title={t("empty.title")} description={t("empty.description")} />;
  const tree = thread.value;
  return (
    <CommentThreadView
      key={sort}
      anchor={anchor}
      sort={sort}
      initialPage={commentPageOf(tree, sort)}
      focus={focus}
      loadPage={async (offset) => ({ success: true, data: commentPageOf(tree, sort, offset) })}
    />
  );
}

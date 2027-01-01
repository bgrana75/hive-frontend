import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";

import { routes } from "@/config/routes";
import {
  contentKey,
  decodeArchiveCursor,
  displayedEditTime,
  encodeArchiveCursor,
  payoutDisplay,
  visibilityOf,
} from "@/domain/content/content";
import { authorChainPage, type ChainContent, type ThreadRoot } from "@/domain/content/content.data";
import { getContentRenderer } from "@/domain/content/content-render";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { likeCounts } from "@/domain/like/like.data";
import { shortenOnFallback } from "@/domain/source/source.data";
import { toUserRef } from "@/domain/user/user";

import { AUTHOR_COMMENT_PAGE_SIZE, type AuthorComment, type AuthorCommentPage } from "./comment";

/**
 * One author's comments (their profile's Comments tab). Reply bodies are not in our mirror, so
 * every page reads HafSQL by author (`authorChainPage`, kind `comment`: replies outside snap
 * threads; two indexed round trips, about 0.2 s each), cached across requests: the first page 2
 * minutes, older pages 10 minutes. Its own module because comment.data.ts is imported by the
 * content mirror, which this reads.
 */

const RECENT_CACHE_LIFE = { stale: 30, revalidate: 120, expire: 600 } as const;
const ARCHIVE_CACHE_LIFE = { stale: 60, revalidate: 600, expire: 3_600 } as const;

/**
 * The ONE place a reply read from the chain becomes an AuthorComment. `render` is the content
 * renderer; `asOf` is when the page was read (payout state).
 */
export function toAuthorComment(
  content: ChainContent,
  root: ThreadRoot,
  { asOf, render, likes }: { asOf: Date; render: (body: string) => string; likes: ReadonlyMap<string, number> },
): AuthorComment {
  const key = contentKey(content.author, content.permlink);
  return {
    key,
    author: toUserRef(content.author),
    permlink: content.permlink,
    url: routes.post(content.author, content.permlink),
    bodyHtml: render(content.body),
    createdAt: content.createdAt.toISOString(),
    editedAt: displayedEditTime(content.createdAt, content.editedAt),
    replyCount: content.replyCount,
    likeCount: likes.get(key) ?? 0,
    payout: payoutDisplay(content, asOf),
    // Shown as a thread shows it: collapsed behind the notice when moderation would hide it.
    visibility: visibilityOf(content.moderation, false),
    thread: { title: root.title, author: toUserRef(root.author) },
  };
}

/**
 * One page of `account`'s replies (not snaps, not replies in snap threads), newest first, after
 * `cursor` (null for the first page). When HafSQL cannot answer, an empty page with `degraded` and a
 * cursor that tries again (the tab shows the notice).
 */
export async function getAuthorComments(account: string, cursor: string | null): Promise<AuthorCommentPage> {
  await connection();
  if (!isAccountName(account)) return { comments: [], nextCursor: null, asOf: new Date().toISOString() };
  const decoded = decodeArchiveCursor(cursor);
  return cachedAuthorComments(account, decoded?.phase === "chain" ? decoded.beforeId : null);
}

async function cachedAuthorComments(account: string, beforeId: number | null): Promise<AuthorCommentPage> {
  "use cache";
  cacheLife(beforeId === null ? RECENT_CACHE_LIFE : ARCHIVE_CACHE_LIFE);
  cacheTag("comments");
  const asOf = new Date();
  const [render, page] = await Promise.all([
    getContentRenderer("comment"),
    authorChainPage(account, "comment", { beforeId, createdBefore: null }, AUTHOR_COMMENT_PAGE_SIZE),
  ]);
  if (page === null) {
    // HafSQL cannot answer: nothing this time, kept briefly, and the same place next time.
    shortenOnFallback("fallback");
    return { comments: [], nextCursor: encodeArchiveCursor({ phase: "chain", beforeId, createdBefore: null }), asOf: asOf.toISOString(), degraded: true };
  }
  shortenOnFallback(...page.items.map(({ content }) => content.source));
  const likes = await likeCounts(page.items.map(({ content }) => content));
  return {
    comments: page.items.flatMap(({ content, root }) => (root ? [toAuthorComment(content, root, { asOf, render, likes })] : [])),
    nextCursor:
      page.nextBeforeId === null ? null : encodeArchiveCursor({ phase: "chain", beforeId: page.nextBeforeId, createdBefore: null }),
    asOf: asOf.toISOString(),
  };
}

"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { ActionBar } from "@/components/content/action-bar";
import { HiddenContent } from "@/components/content/hidden-content";
import { RenderedBody } from "@/components/content/rendered-body";
import { useContentActions } from "@/components/content/use-content-actions";
import { Card } from "@/components/ui/card";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { AuthorComment } from "@/domain/comment/comment";

/**
 * A comment in an author's list (their profile's Comments tab): "on <post title> by @author" and
 * the age, both linking to the comment in its thread; the body from the one renderer (behind the
 * hidden-content notice when moderation would hide it, as in a thread); the comment action row,
 * whose reply count opens the thread.
 */
export function AuthorCommentCard({ comment, reference }: { comment: AuthorComment; reference: string }) {
  const t = useTranslations("Profile");
  const p = useTranslations("Post");
  const actions = useContentActions({ author: comment.author.name, permlink: comment.permlink }, comment.likeCount, comment.payout);
  const headingId = `comment-${comment.key.replace(/[^a-z0-9-]/gi, "-")}`;
  return (
    <Card as="article" flushOnPhone aria-labelledby={headingId} data-slot="author-comment">
      <p id={headingId} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {t.rich("commentOn", {
            title: comment.thread.title || t("aPost"),
            post: (chunks) => (
              <Link href={comment.url} className="focus-ring rounded-sm font-semibold text-foreground hover:underline">
                {chunks}
              </Link>
            ),
          })}{" "}
          {t("by")} <UserLink user={comment.thread.author} />
        </span>
        <span aria-hidden>{p("separator")}</span>
        <Link href={comment.url} className="focus-ring shrink-0 rounded-sm hover:underline">
          <RelativeTime date={comment.createdAt} reference={reference} />
        </Link>
        {comment.editedAt ? (
          <>
            <span aria-hidden>{p("separator")}</span>
            <span>{p("edited")}</span>
          </>
        ) : null}
      </p>
      <HiddenContent visibility={comment.visibility} kind="comment">
        <RenderedBody html={comment.bodyHtml} variant="comment" />
      </HiddenContent>
      <ActionBar
        variant="comment"
        like={actions.like}
        replies={{ count: comment.replyCount, href: comment.url }}
        vote={actions.vote}
        onTip={actions.onTip}
      />
    </Card>
  );
}

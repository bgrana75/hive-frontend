"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { ActionBar } from "@/components/content/action-bar";
import { HiddenContent } from "@/components/content/hidden-content";
import { RenderedBody } from "@/components/content/rendered-body";
import { Button } from "@/components/ui/button";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import { COMMENT_MAX_DEPTH, type CommentNode } from "@/domain/comment/comment";

export type CommentListProps = {
  comments: CommentNode[];
  /** ISO "now" the thread was read at (CommentPage.asOf): the reference for time labels. */
  reference: string;
  /** Nesting level of this list on the page: 0 for top-level comments. */
  level?: number;
  /** Key of the comment whose permalink is open: highlighted. */
  focusKey?: string | null;
};

/**
 * A list of sibling comments, Reddit style. Comments by automated accounts come last (the DAL sorts
 * them there) and are folded behind one "N automated comments hidden · Show" row.
 */
export function CommentList({ comments, reference, level = 0, focusKey = null }: CommentListProps) {
  const t = useTranslations("Comments");
  const [showAutomated, setShowAutomated] = useState(false);
  const people = comments.filter(({ automated }) => !automated);
  const automated = comments.filter((comment) => comment.automated && comment.key !== focusKey);
  const focusedBot = comments.find((comment) => comment.automated && comment.key === focusKey);
  const visible = showAutomated ? [...people, ...automated] : people;
  if (focusedBot) visible.unshift(focusedBot);

  return (
    <>
      {visible.length > 0 ? (
        <ul className="flex flex-col gap-4" data-level={level}>
          {visible.map((comment) => (
            <CommentItem key={comment.key} comment={comment} reference={reference} level={level} focusKey={focusKey} />
          ))}
        </ul>
      ) : null}
      {automated.length > 0 ? (
        <p className="flex items-center gap-1 text-[13px] text-muted-foreground">
          {t(showAutomated ? "automatedShown" : "automatedHidden", { count: automated.length })}
          <span aria-hidden>·</span>
          <Button variant="ghost" size="sm" aria-expanded={showAutomated} onClick={() => setShowAutomated((v) => !v)}>
            {t(showAutomated ? "hide" : "show")}
          </Button>
        </p>
      ) : null}
    </>
  );
}

function CommentItem({
  comment,
  reference,
  level,
  focusKey,
}: {
  comment: CommentNode;
  reference: string;
  level: number;
  focusKey: string | null;
}) {
  const t = useTranslations("Comments");
  const p = useTranslations("Post");
  const requireLogin = useRequireLogin();
  const [collapsed, setCollapsed] = useState(false);
  const headingId = `comment-${comment.key.replace(/[^a-z0-9-]/gi, "-")}`;
  const focused = comment.key === focusKey;
  const atDepthLimit = level >= COMMENT_MAX_DEPTH - 1;

  return (
    <li>
      <article
        aria-labelledby={headingId}
        data-slot="comment"
        data-focused={focused || undefined}
        data-automated={comment.automated || undefined}
        className={`flex flex-col gap-1.5 ${comment.automated ? "opacity-75" : ""}`}
      >
        <div
          className={`flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground ${focused ? "-mx-1.5 rounded-lg bg-accent px-1.5 py-1" : ""}`}
        >
          <UserAvatar user={comment.author} size="sm" decorative />
          <span id={headingId} className="font-semibold text-foreground">
            <UserLink user={comment.author} />
          </span>
          <span aria-hidden>{p("separator")}</span>
          <Link href={comment.url} className="focus-ring rounded-sm hover:underline" aria-label={t("permalink")}>
            <RelativeTime date={comment.createdAt} reference={reference} />
          </Link>
          {comment.editedAt ? (
            <>
              <span aria-hidden>{p("separator")}</span>
              <span>{p("edited")}</span>
            </>
          ) : null}
          {collapsed ? (
            <span className="truncate">{t("collapsedReplies", { count: comment.replyCount })}</span>
          ) : null}
          <span className="ml-auto">
            <Button
              variant="ghost"
              size="icon-sm"
              label={t(collapsed ? "expand" : "collapse", { name: comment.author.name })}
              // No aria-expanded: the ghost button paints it as a pressed surface on every comment.
              // The label says what the button does ("Collapse the comment by @name").
              onClick={() => setCollapsed((value) => !value)}
            >
              {collapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
            </Button>
          </span>
        </div>
        {collapsed ? null : (
          <div className="ml-4 flex flex-col gap-1.5 border-l border-border pl-5 max-sm:pl-3">
            <HiddenContent visibility={comment.visibility} kind="comment">
              <RenderedBody html={comment.bodyHtml} variant="comment" />
            </HiddenContent>
            <ActionBar
              variant="comment"
              like={{ liked: false, count: comment.likeCount, onToggle: requireLogin("like") }}
              replies={{ count: comment.replyCount, onReply: requireLogin("reply") }}
              vote={{
                amount: comment.payout.amount,
                paidOut: comment.payout.paidOut,
                onUpvote: requireLogin("vote"),
                onDownvote: requireLogin("vote"),
              }}
              onTip={requireLogin("tip")}
            />
            {comment.children.length > 0 ? (
              <div className="pt-1">
                <CommentList comments={comment.children} reference={reference} level={level + 1} focusKey={focusKey} />
              </div>
            ) : null}
            {comment.moreReplies > 0 ? (
              <Link
                href={comment.url}
                className="focus-ring w-fit rounded-sm text-[13px] font-semibold text-foreground hover:underline"
              >
                {atDepthLimit && comment.children.length === 0
                  ? t("continueThread")
                  : t("moreReplies", { count: comment.moreReplies })}
              </Link>
            ) : null}
          </div>
        )}
      </article>
    </li>
  );
}

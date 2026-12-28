"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { ActionBar } from "@/components/content/action-bar";
import { FoldRow } from "@/components/content/fold-row";
import { useContentPreferences, useMutedAuthors } from "@/components/content/posting-provider";
import { useContentActions } from "@/components/content/use-content-actions";
import { HiddenContent } from "@/components/content/hidden-content";
import { RenderedBody } from "@/components/content/rendered-body";
import { Button } from "@/components/ui/button";
import { ChevronDownIcon, ChevronRightIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import { COMMENT_MAX_DEPTH, type CommentNode } from "@/domain/comment/comment";
import { changeOf, NO_CHANGES, visibleChildren } from "@/domain/comment/comment-edits";

import { CommentComposer, EditCommentComposer } from "./comment-composer";
import { CommentOwnerMenu } from "./comment-owner-menu";
import { useThreadWriting } from "./comment-thread-context";

export type CommentListProps = {
  comments: CommentNode[];
  /** ISO "now" the thread was read at (CommentPage.asOf): the reference for time labels. */
  reference: string;
  /** Nesting level of this list on the page: 0 for top-level comments. */
  level?: number;
  /** Key of the comment whose permalink is open: highlighted. */
  focusKey?: string | null;
  /** Key of what these comments reply to: the viewer's new replies to it are added at the end. */
  parentKey?: string | null;
};

/**
 * A list of sibling comments, Reddit style. Comments by automated accounts come last (the DAL sorts
 * them there) and are folded behind one "N automated comments hidden · Show" row, unless the viewer
 * turned "Hide automated comments and snaps" off (Settings → Content): then they are shown, with
 * the same row to fold them. Comments by accounts the viewer mutes (their own mutes and the mute
 * lists they follow, `useMutedAuthors`) are folded the same way behind their own row. The thread
 * data is the same for everyone; only this list decides, in the browser. The open permalink's
 * comment is never folded.
 */
export function CommentList({ comments: loaded, reference, level = 0, focusKey = null, parentKey = null }: CommentListProps) {
  const t = useTranslations("Comments");
  const writing = useThreadWriting();
  const { preferences } = useContentPreferences();
  // The viewer's own Show / Hide on this list wins over their setting.
  const [toggled, setToggled] = useState<boolean | null>(null);
  const showAutomated = toggled ?? !preferences.hideAutomated;
  const [showMuted, setShowMuted] = useState(false);
  const comments = parentKey ? visibleChildren(loaded, parentKey, writing?.changes ?? NO_CHANGES) : loaded;
  const isMuted = useMutedAuthors(comments.map(({ author }) => author.name));
  const folded = (comment: CommentNode) => comment.key !== focusKey && isMuted(comment.author.name);
  const muted = comments.filter(folded);
  const people = comments.filter((comment) => !comment.automated && !folded(comment));
  const automated = comments.filter((comment) => comment.automated && comment.key !== focusKey && !folded(comment));
  const focusedBot = comments.find((comment) => comment.automated && comment.key === focusKey);
  const visible = [...people, ...(showAutomated ? automated : []), ...(showMuted ? muted : [])];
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
        <FoldRow
          label={t(showAutomated ? "automatedShown" : "automatedHidden", { count: automated.length })}
          expanded={showAutomated}
          onToggle={() => setToggled(!showAutomated)}
        />
      ) : null}
      {muted.length > 0 ? (
        <FoldRow
          label={t(showMuted ? "mutedShown" : "mutedHidden", { count: muted.length })}
          expanded={showMuted}
          onToggle={() => setShowMuted(!showMuted)}
        />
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
  const actions = useContentActions({ author: comment.author.name, permlink: comment.permlink }, comment.likeCount, comment.payout);
  const session = useSession();
  const writing = useThreadWriting();
  const change = writing ? changeOf(writing.changes, comment.key) : null;
  const own = session?.account === comment.author.name;
  const replying = writing?.replyingTo === comment.key;
  const editing = writing?.editing === comment.key;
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
          <Link href={comment.url} className="focus-ring rounded-sm whitespace-nowrap hover:underline" aria-label={t("permalink")}>
            <RelativeTime date={comment.createdAt} reference={reference} />
          </Link>
          {comment.editedAt ? (
            <>
              <span aria-hidden>{p("separator")}</span>
              <span>{p("edited")}</span>
            </>
          ) : null}
          {change && change.kind !== "deleted" ? (
            <>
              <span aria-hidden>{p("separator")}</span>
              <span role="status">{t(`change.${change.kind}.${change.status}`)}</span>
            </>
          ) : null}
          {collapsed ? (
            <span className="truncate">{t("collapsedReplies", { count: comment.replyCount })}</span>
          ) : null}
          <span className="ml-auto flex items-center">
            {own && writing && !change ? (
              <CommentOwnerMenu
                name={comment.author.name}
                canDelete={comment.canDelete}
                onEdit={() => writing.setEditing(comment.key)}
                onDelete={() => session && void writing.remove(session, comment)}
              />
            ) : null}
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
            {editing && writing ? (
              <EditCommentComposer comment={comment} onClose={() => writing.setEditing(null)} />
            ) : change?.body !== undefined ? (
              <p className="text-sm whitespace-pre-wrap">{change.body}</p>
            ) : (
              <HiddenContent visibility={comment.visibility} kind="comment">
                <RenderedBody html={comment.bodyHtml} variant="comment" />
              </HiddenContent>
            )}
            <ActionBar
              variant="comment"
              like={actions.like}
              replies={{ count: comment.replyCount, onReply: writing ? actions.requireLogin("reply", () => writing.setReplyingTo(comment.key)) : actions.onReply }}
              vote={actions.vote}
              onTip={actions.onTip}
            />
            {replying && writing ? (
              <CommentComposer
                parent={{ author: comment.author.name, permlink: comment.permlink, depth: comment.depth }}
                onClose={() => writing.setReplyingTo(null)}
                autoFocus
              />
            ) : null}
            <div className="pt-1 empty:hidden">
              <CommentList comments={comment.children} reference={reference} level={level + 1} focusKey={focusKey} parentKey={comment.key} />
            </div>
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

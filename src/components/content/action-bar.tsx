"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";

import { LikeControl, type LikeControlProps } from "@/components/like/like-control";
import { ReblogControl, type ReblogControlProps } from "@/components/reblog/reblog-control";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CrossPostIcon, DownvoteIcon, MoreIcon, ReplyIcon, SaveIcon, ShareIcon, TipIcon } from "@/components/ui/icons";
import { useElementWidth } from "@/components/ui/use-element-width";
import { usePop } from "@/components/ui/use-pop";
import { VoteBadge, type VoteBadgeProps } from "@/components/vote/vote-badge";
import { TipButton } from "@/components/wallet/tip-button";
import { formatCount } from "@/lib/format-count";

/**
 * Where the bar is used. One component for every Hive "comment" (post, snap, reply):
 * - card: feed cards and the post page. Like, comments, vote; reblog (not on the viewer's own
 *   posts), tip, save, share, cross-post as room allows, the rest in More.
 * - snap: snaps. Like, replies, vote; tip and share as room allows. With `quiet` (the timeline and
 *   the snap page, X-like): plain muted icons and small counts, no pills, 32px (44px touch targets
 *   on phones), colour only on hover and once liked or voted.
 * - comment: replies in a thread. Compact like, Reply, compact vote; Tip as room allows.
 */
export type ActionBarVariant = "card" | "snap" | "comment";

export type ActionBarProps = {
  variant?: ActionBarVariant;
  like: Omit<LikeControlProps, "size">;
  /** Number of replies, and where they are (link) or how to start one (callback). */
  replies: { count: number; href?: string; onReply?: () => void };
  vote: Omit<VoteBadgeProps, "size">;
  onTip?: () => void;
  /** The Reblog control; card variant only (posts: snaps and comments are not reblogged), absent on the viewer's own posts. */
  reblog?: ReblogControlProps | null;
  /** "Cross-post to community" (`useCrossPost`): its action and dialog; card variant only. */
  crossPost?: { onOpen: () => void; dialog: ReactNode };
  /** Bookmark state; card variant only. */
  save?: { saved: boolean; onToggle?: () => void };
  onShare?: () => void;
  /**
   * "Not interested" (`useNotInterested`): a checkable item that lives in More only, so More is
   * shown at every width while it is offered; card variant only.
   */
  notInterested?: { on: boolean; onToggle: () => void } | null;
  /** The quiet look (snap variant only): plain icons, no pills. */
  quiet?: boolean;
};

/** The actions that give way to the More menu when the row is narrow. */
type SecondaryAction = "reblog" | "tip" | "save" | "share" | "crossPost";

/**
 * THE overflow rule, one table per variant: in order, each secondary action and the row width (rem)
 * from which it shows in the row; below that it is in More. `show` is the same width as a container
 * query (Tailwind needs the literal class), `px` its pixels for the menu (which is portalled, so
 * outside the container). `moreHiddenFrom`: the width from which every action fits and More goes.
 * The widths were measured with the longest labels (pt-BR, es) and a long payout, so the row never
 * wraps. `downvote`: below that width the vote badge's down arrow gives way to More too and its vote
 * count is left to the voters button's name (the badge, its place, the amount and the up arrow
 * stay): a 360 px phone's post row is like, comments, More and the badge with its up arrow; the
 * snap row (under the avatar on phones) likewise.
 */
const OVERFLOW: Record<
  ActionBarVariant | "quiet",
  { actions: readonly { action: SecondaryAction; show: string; px: number }[]; moreHidden: string; downvote: { show: string; px: number } }
> = {
  card: {
    downvote: { show: "@min-[23rem]:contents", px: 368 },
    actions: [
      { action: "reblog", show: "@min-[30rem]:contents", px: 480 },
      { action: "tip", show: "@min-[36rem]:contents", px: 576 },
      { action: "save", show: "@min-[38.5rem]:contents", px: 616 },
      { action: "share", show: "@min-[41rem]:contents", px: 656 },
      { action: "crossPost", show: "@min-[44rem]:contents", px: 704 },
    ],
    moreHidden: "@min-[44rem]:hidden",
  },
  snap: {
    downvote: { show: "@min-[22rem]:contents", px: 352 },
    actions: [
      { action: "tip", show: "@min-[30rem]:contents", px: 480 },
      { action: "share", show: "@min-[33rem]:contents", px: 528 },
    ],
    moreHidden: "@min-[33rem]:hidden",
  },
  // The snaps' quiet row: icons only, 32px each, so everything fits sooner (all inline measured at
  // 306px with a $1.23 payout; a 360px phone's row, 344px, keeps them all).
  quiet: {
    downvote: { show: "@min-[18rem]:contents", px: 288 },
    actions: [
      { action: "tip", show: "@min-[20rem]:contents", px: 320 },
      { action: "share", show: "@min-[21.5rem]:contents", px: 344 },
    ],
    moreHidden: "@min-[21.5rem]:hidden",
  },
  // Measured again 2026-12-27 with pt-BR's "US$ 0,003" (since 2026-12-29 "$0,003", shorter) and "Responder": below 22rem the down arrow
  // goes to More, below 20rem Reply is its icon (ReplyAction), so a deep reply on a 320px phone fits.
  comment: {
    downvote: { show: "@min-[22rem]:contents", px: 352 },
    actions: [{ action: "tip", show: "@min-[24rem]:contents", px: 384 }],
    moreHidden: "@min-[24rem]:hidden",
  },
};

/**
 * The row of actions under a post, snap or comment, always ONE line. Like, comments (Reply on
 * comments) and the Hive vote are always in the row, the vote badge at the far end; the other
 * actions show as the row's width allows (container queries, so the server's HTML is laid out right
 * at once) and the rest are in one "More" menu, in the same order. Every action keeps its behaviour
 * wherever it is: the Reblog control stays mounted when it gives way (its explainer still opens),
 * Save and Reblog are checkable items with their state, the cross-post dialog is always mounted.
 * "Not interested" is only ever in More (and keeps More in the row at every width).
 */
export function ActionBar({ variant = "card", like, replies, vote, onTip, reblog, crossPost, save, onShare, notInterested, quiet: wantsQuiet = false }: ActionBarProps) {
  const t = useTranslations("ActionBar");
  const tip = useTranslations("Tip");
  const reblogText = useTranslations("Reblog");
  const voteText = useTranslations("Vote");
  const rowRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rowRef);
  const compact = variant === "comment";
  const quiet = wantsQuiet && variant === "snap";
  const size = compact ? "sm" : quiet ? "quiet" : "md";
  const iconSize = compact ? "icon-sm" : quiet ? "icon-quiet" : "icon";

  // What this bar has, in the table's order.
  const available: Record<SecondaryAction, boolean> = {
    reblog: variant === "card" && Boolean(reblog),
    tip: true,
    save: variant === "card" && Boolean(save),
    share: variant !== "comment",
    crossPost: variant === "card" && Boolean(crossPost),
  };
  const overflow = OVERFLOW[quiet ? "quiet" : variant];
  const tiers = overflow.actions.filter(({ action }) => available[action]);
  // Before the row is measured (and on the server) every action is offered in the menu.
  const inMenu = tiers.filter(({ px }) => width < px).map(({ action }) => action);
  const { downvote } = overflow;
  // The badge has arrows until payout; below its width the down arrow is a menu item.
  const downvoteInMenu = !vote.paidOut && Boolean(vote.onDownvote) && width < downvote.px;
  // A menu-only item keeps More at every width.
  const menuOnly = variant === "card" && notInterested ? notInterested : null;
  const moreClass = menuOnly ? "" : tiers.length > 0 ? overflow.moreHidden : downvote.show.replace(":contents", ":hidden");

  const inline: Record<SecondaryAction, () => ReactNode> = {
    reblog: () => (reblog ? <ReblogControl {...reblog} /> : null),
    tip: () => <TipButton size={size} onTip={onTip} iconOnlyOnPhone={variant === "snap"} />,
    save: () =>
      save ? (
        <SaveButton label={t("save")} saved={save.saved} onToggle={save.onToggle} />
      ) : null,
    share: () => (
      <Button variant="ghost" size={iconSize} label={t("share")} onClick={onShare}>
        <ShareIcon />
      </Button>
    ),
    crossPost: () =>
      crossPost ? (
        <Button variant="ghost" size="icon" label={t("crossPost")} onClick={crossPost.onOpen} data-slot="cross-post-button">
          <CrossPostIcon />
        </Button>
      ) : null,
  };

  const menuItem: Record<SecondaryAction, () => ReactNode> = {
    reblog: () =>
      reblog ? (
        <DropdownMenuCheckboxItem key="reblog" checked={reblog.reblogged} disabled={reblog.pending} onCheckedChange={() => reblog.onToggle?.()}>
          {reblogText("label")}
        </DropdownMenuCheckboxItem>
      ) : null,
    tip: () => (
      <DropdownMenuItem key="tip" onClick={onTip}>
        <TipIcon aria-hidden />
        {tip("label")}
      </DropdownMenuItem>
    ),
    save: () =>
      save ? (
        <DropdownMenuCheckboxItem key="save" checked={save.saved} onCheckedChange={() => save.onToggle?.()}>
          {t("save")}
        </DropdownMenuCheckboxItem>
      ) : null,
    share: () => (
      <DropdownMenuItem key="share" onClick={onShare}>
        <ShareIcon aria-hidden />
        {t("share")}
      </DropdownMenuItem>
    ),
    crossPost: () =>
      crossPost ? (
        <DropdownMenuItem key="crossPost" onClick={crossPost.onOpen}>
          <CrossPostIcon aria-hidden />
          {t("crossPost")}
        </DropdownMenuItem>
      ) : null,
  };

  return (
    <div
      ref={rowRef}
      role="group"
      aria-label={t("label")}
      data-slot="action-bar"
      data-variant={variant}
      data-look={quiet ? "quiet" : undefined}
      className={`@container ${compact ? "-ml-2.5" : quiet ? "-ml-2" : variant === "snap" ? "sm:-ml-3" : ""}`}
    >
      {/* The row itself (the root is the container its queries read): tighter gaps on the narrowest rows. */}
      <div className="flex flex-nowrap items-center gap-0 @min-[22rem]:gap-1">
        <LikeControl {...like} size={size} />
        {compact ? <ReplyAction {...replies} /> : <RepliesCount {...replies} size={quiet ? "quiet" : "md-snug"} />}
        {tiers.map(({ action, show }) => (
          <span key={action} className={`hidden ${show}`} data-action={action}>
            {inline[action]()}
          </span>
        ))}
        {tiers.length > 0 || !vote.paidOut || menuOnly ? (
          // Shown while something is in it: below the last secondary action's width, or the down arrow's; always with a menu-only item.
          <span className={`flex ${moreClass}`}>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size={iconSize} label={t("more")} data-slot="action-more" />}>
                <MoreIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {inMenu.map((action) => menuItem[action]())}
                {downvoteInMenu ? (
                  <DropdownMenuCheckboxItem key="downvote" checked={vote.vote === "down"} disabled={vote.pending} onCheckedChange={() => vote.onDownvote?.()}>
                    <DownvoteIcon aria-hidden />
                    {voteText("downvote")}
                  </DropdownMenuCheckboxItem>
                ) : null}
                {menuOnly ? (
                  <DropdownMenuCheckboxItem key="notInterested" checked={menuOnly.on} onCheckedChange={() => menuOnly.onToggle()}>
                    {t("notInterested")}
                  </DropdownMenuCheckboxItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        ) : null}
        {crossPost?.dialog}
        <div className="ml-auto">
          <VoteBadge {...vote} size={size} narrowFrom={downvote.show} />
        </div>
      </div>
    </div>
  );
}

/** Comment count with the speech-bubble icon. An empty count shows the icon only. */
function RepliesCount({ count, href, onReply, size }: ActionBarProps["replies"] & { size: "md-snug" | "quiet" }) {
  const t = useTranslations("ActionBar");
  const locale = useLocale();
  const content = (
    <>
      <ReplyIcon aria-hidden />
      <span className="sr-only">{t("replies", { count })}</span>
      {count > 0 ? <span aria-hidden>{formatCount(count, locale)}</span> : null}
    </>
  );
  if (href) {
    return (
      <Button variant="ghost" size={size} nativeButton={false} render={<Link href={href} />}>
        {content}
      </Button>
    );
  }
  return (
    <Button variant="ghost" size={size} onClick={onReply}>
      {content}
    </Button>
  );
}

/** The text "Reply" action in comment rows: opens the composer (`onReply`), or the thread (`href`, outside one). */
function ReplyAction({ href, onReply }: ActionBarProps["replies"]) {
  const t = useTranslations("ActionBar");
  // On the narrowest rows (a deep reply on a phone) the word gives way to the icon; its name stays.
  const content = (
    <>
      <ReplyIcon aria-hidden className="@min-[20rem]:hidden" />
      <span className="sr-only @min-[20rem]:not-sr-only">{t("reply")}</span>
    </>
  );
  if (href && !onReply) {
    return (
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={href} />}>
        {content}
      </Button>
    );
  }
  return (
    <Button variant="ghost" size="sm" onClick={onReply}>
      {content}
    </Button>
  );
}

/** Save in the row: pressed state, and the small pop when the reader saves (not when it arrives saved). */
function SaveButton({ label, saved, onToggle }: { label: string; saved: boolean; onToggle?: () => void }) {
  const icon = useRef<HTMLSpanElement>(null);
  const [pops, setPops] = useState(0);
  usePop(icon, pops);
  return (
    <Button
      variant="ghost"
      size="icon"
      label={label}
      aria-pressed={saved}
      onClick={() => {
        if (!saved) setPops((count) => count + 1);
        onToggle?.();
      }}
    >
      <span ref={icon} className="inline-flex">
        <SaveIcon className={saved ? "fill-current" : undefined} />
      </span>
    </Button>
  );
}

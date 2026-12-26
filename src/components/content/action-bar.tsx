import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LikeControl, type LikeControlProps } from "@/components/like/like-control";
import { ReblogControl, type ReblogControlProps } from "@/components/reblog/reblog-control";
import { Button } from "@/components/ui/button";
import { CrossPostIcon, ReplyIcon, SaveIcon, ShareIcon } from "@/components/ui/icons";
import { VoteBadge, type VoteBadgeProps } from "@/components/vote/vote-badge";
import { TipButton } from "@/components/wallet/tip-button";
import { formatCount } from "@/lib/format-count";

/**
 * Where the bar is used. One component for every Hive "comment" (post, snap, reply):
 * - card: feed cards and the post page. Like, comments, reblog (not on the viewer's own posts),
 *   cross-post (icon only), tip, save, share, vote.
 * - snap: snaps. Like, replies, tip, share (icon only), vote. On phones tip is icon only and share
 *   is left out, so the row is one line (mobile-snaps mock-up).
 * - comment: replies in a thread. Compact like, Reply, Tip, compact vote.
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
  /** "Cross-post to community" (`useCrossPost`): an icon button next to Reblog and its dialog; card variant only. */
  crossPost?: { onOpen: () => void; dialog: ReactNode };
  /** Bookmark state; card variant only. */
  save?: { saved: boolean; onToggle?: () => void };
  onShare?: () => void;
};

/**
 * The row of actions under a post, snap or comment. The three separate actions (heart, tip, Hive
 * vote) keep their places: the vote badge always sits at the far end. Wraps on narrow screens.
 */
export function ActionBar({ variant = "card", like, replies, vote, onTip, reblog, crossPost, save, onShare }: ActionBarProps) {
  const t = useTranslations("ActionBar");
  const compact = variant === "comment";
  const size = compact ? "sm" : "md";

  return (
    <div
      role="group"
      aria-label={t("label")}
      data-slot="action-bar"
      data-variant={variant}
      className={`flex flex-wrap items-center ${variant === "card" ? "gap-1 sm:gap-2" : "gap-1"} ${compact ? "-ml-2.5" : variant === "snap" ? "-ml-3" : ""}`}
    >
      <LikeControl {...like} size={size} />
      {compact ? <ReplyAction {...replies} /> : <RepliesCount {...replies} />}
      {variant === "card" && reblog ? <ReblogControl {...reblog} /> : null}
      {variant === "card" && crossPost ? (
        <>
          <Button variant="ghost" size="icon" label={t("crossPost")} onClick={crossPost.onOpen} data-slot="cross-post-button">
            <CrossPostIcon />
          </Button>
          {crossPost.dialog}
        </>
      ) : null}
      <TipButton size={size} onTip={onTip} iconOnlyOnPhone={variant === "snap"} />
      {variant === "card" && save ? (
        <LabelledAction
          icon={<SaveIcon aria-hidden className={save.saved ? "fill-current" : undefined} />}
          label={t("save")}
          pressed={save.saved}
          onClick={save.onToggle}
        />
      ) : null}
      {variant === "card" ? <LabelledAction icon={<ShareIcon aria-hidden />} label={t("share")} onClick={onShare} /> : null}
      {variant === "snap" ? (
        <span className="contents max-sm:hidden">
          <Button variant="ghost" size="icon" label={t("share")} onClick={onShare}>
            <ShareIcon />
          </Button>
        </span>
      ) : null}
      <div className="ml-auto">
        <VoteBadge {...vote} size={size} />
      </div>
    </div>
  );
}

/**
 * A quiet action with icon and text from the sm breakpoint up, icon only (same accessible name) on
 * phones, so the card's action row fits one line at 390px with the vote badge on the next.
 */
function LabelledAction({
  icon,
  label,
  pressed,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  pressed?: boolean;
  onClick?: () => void;
}) {
  return (
    <>
      <span className="contents max-sm:hidden">
        <Button variant="ghost" aria-pressed={pressed} onClick={onClick}>
          {icon}
          {label}
        </Button>
      </span>
      <span className="contents sm:hidden">
        <Button variant="ghost" size="icon" label={label} aria-pressed={pressed} onClick={onClick}>
          {icon}
        </Button>
      </span>
    </>
  );
}

/** Comment count with the speech-bubble icon. An empty count shows the icon only. */
function RepliesCount({ count, href, onReply }: ActionBarProps["replies"]) {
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
      <Button variant="ghost" nativeButton={false} render={<Link href={href} />}>
        {content}
      </Button>
    );
  }
  return (
    <Button variant="ghost" onClick={onReply}>
      {content}
    </Button>
  );
}

/** The text "Reply" action in comment rows: opens the composer (`onReply`), or the thread (`href`, outside one). */
function ReplyAction({ href, onReply }: ActionBarProps["replies"]) {
  const t = useTranslations("ActionBar");
  if (href && !onReply) {
    return (
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={href} />}>
        {t("reply")}
      </Button>
    );
  }
  return (
    <Button variant="ghost" size="sm" onClick={onReply}>
      {t("reply")}
    </Button>
  );
}

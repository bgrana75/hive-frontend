"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { ReactionControl } from "@/components/content/reaction-control";
import { Button } from "@/components/ui/button";
import { LikeIcon } from "@/components/ui/icons";
import { formatCount } from "@/lib/format-count";

export type LikeControlProps = {
  /** Whether the current user likes this item. Pass the optimistic value while a like is pending. */
  liked: boolean;
  /** Total likes, including the optimistic one. */
  count: number;
  onToggle?: () => void;
  /** True while the like is being broadcast: the heart ignores clicks, focus stays. */
  pending?: boolean;
  /** md: posts and snaps (tinted pill). sm: comments (no surface). */
  size?: "md" | "sm";
  /** Who liked (built, not yet approved): the count opens this list. Loaded only when opened. */
  likersPanel?: ReactNode;
  likersOpen?: boolean;
  onLikersOpenChange?: (open: boolean) => void;
};

/**
 * The heart: free, unlimited, the feed's interest signal (docs/UI_DESIGN.md). Kept visually apart
 * from the Hive vote. Two targets in one `ReactionControl`: the heart likes or unlikes (pressed and
 * filled when liked; the md pill fills too), the count opens who liked. Presentational: the parent
 * owns the state and the chain call (`useLikeControl`).
 */
export function LikeControl({ liked, count, onToggle, pending = false, size = "md", likersPanel, likersOpen = false, onLikersOpenChange }: LikeControlProps) {
  const t = useTranslations("Like");
  const locale = useLocale();
  return (
    <ReactionControl
      tone={size === "md" ? "like" : "like-quiet"}
      size={size}
      label={t("group")}
      active={liked && size === "md"}
      busy={pending}
      divider={size === "md"}
      leading={
        <Button
          variant="reaction"
          size={size === "md" ? "icon" : "icon-sm"}
          label={t("label")}
          aria-pressed={liked}
          aria-busy={pending || undefined}
          disabled={pending}
          focusableWhenDisabled
          onClick={onToggle}
          data-slot="like-button"
        >
          <LikeIcon strokeWidth={2.2} />
        </Button>
      }
      count={formatCount(count, locale)}
      countLabel={t("open", { count })}
      list={
        likersPanel
          ? { open: likersOpen, onOpenChange: (open) => onLikersOpenChange?.(open), title: t("likers.title", { count }), panel: likersPanel }
          : undefined
      }
    />
  );
}

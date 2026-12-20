import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { LikeIcon } from "@/components/ui/icons";
import { formatCount } from "@/lib/format-count";

export type LikeButtonProps = {
  /** Whether the current user likes this item. Pass the optimistic value while a like is pending. */
  liked: boolean;
  /** Total likes, including the optimistic one. */
  count: number;
  onToggle?: () => void;
  /** True while the like is being broadcast: clicks are ignored, focus stays. */
  pending?: boolean;
  /** md: posts and snaps (tinted pill). sm: comments (no surface). */
  size?: "md" | "sm";
};

/**
 * The heart: free, unlimited, the feed's interest signal (docs/UI_DESIGN.md). Kept visually apart
 * from the Hive vote. Presentational: the parent owns the state and the chain call.
 */
export function LikeButton({ liked, count, onToggle, pending = false, size = "md" }: LikeButtonProps) {
  const t = useTranslations("Like");
  const locale = useLocale();
  return (
    <Button
      variant={size === "md" ? "like" : "like-quiet"}
      size={size}
      aria-pressed={liked}
      aria-busy={pending || undefined}
      disabled={pending}
      focusableWhenDisabled
      onClick={onToggle}
      data-slot="like-button"
    >
      <LikeIcon aria-hidden strokeWidth={2.2} />
      <span className="sr-only">{t("label")}</span>{" "}
      <span>{formatCount(count, locale)}</span>
    </Button>
  );
}

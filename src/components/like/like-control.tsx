"use client";

import { useLocale, useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { ReactionControl } from "@/components/content/reaction-control";
import { Button } from "@/components/ui/button";
import { LikeIcon } from "@/components/ui/icons";
import { RollingCount, type CountRoll } from "@/components/ui/rolling-count";
import { formatCount } from "@/lib/format-count";
import { KEYFRAMES, MOTION, play } from "@/lib/motion";

import { likeMotion, type LikeMotion, type LikeShown } from "./like-motion";

export type LikeControlProps = {
  /** Whether the current user likes this item. Pass the optimistic value while a like is pending. */
  liked: boolean;
  /** Total likes, including the optimistic one. */
  count: number;
  onToggle?: () => void;
  /** True while the like is being broadcast: the heart ignores clicks, focus stays. */
  pending?: boolean;
  /** md: posts (tinted pill). sm: comments (no surface). quiet: the snaps' quiet row (plain, muted until liked). */
  size?: "md" | "sm" | "quiet";
  /**
   * The reader's own presses on this heart (the like store's `taps`): when it changes with the new
   * state, the heart pops and bursts (a like) and the count rolls (`likeMotion`). Without it nothing moves.
   */
  taps?: number;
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
export function LikeControl({ liked, count, onToggle, pending = false, size = "md", taps = 0, likersPanel, likersOpen = false, onLikersOpenChange }: LikeControlProps) {
  const t = useTranslations("Like");
  const locale = useLocale();
  const heartRef = useRef<HTMLSpanElement>(null);
  const burstRef = useRef<HTMLSpanElement>(null);
  const motion = useLikeMotion({ liked, count, taps }, heartRef, burstRef);
  const text = formatCount(count, locale);
  const roll: CountRoll | null = motion.roll ? { direction: motion.roll, from: formatCount(motion.from, locale), id: motion.id } : null;
  return (
    <ReactionControl
      tone={size === "md" ? "like" : size === "sm" ? "like-quiet" : "like-plain"}
      size={size}
      label={t("group")}
      active={liked && size !== "sm"}
      busy={pending}
      divider={size === "md"}
      leading={
        <Button
          variant="reaction"
          size={size === "md" ? "icon" : size === "sm" ? "icon-sm" : "icon-quiet"}
          label={t("label")}
          aria-pressed={liked}
          aria-busy={pending || undefined}
          disabled={pending}
          focusableWhenDisabled
          onClick={onToggle}
          data-slot="like-button"
        >
          <span className="relative inline-flex" data-slot="like-heart">
            <span ref={heartRef} className="inline-flex">
              <LikeIcon strokeWidth={2.2} />
            </span>
            <span ref={burstRef} aria-hidden className="like-burst" />
          </span>
        </Button>
      }
      count={<RollingCount text={text} roll={roll} />}
      countLabel={t("open", { count })}
      list={
        likersPanel
          ? { open: likersOpen, onOpenChange: (open) => onLikersOpenChange?.(open), title: t("likers.title", { count }), panel: likersPanel }
          : undefined
      }
    />
  );
}

/**
 * The heart's motion: what changed since the last state shown (`likeMotion`), each change numbered
 * so it plays once (a kept page shown again re-runs effects, not motions). The pop and the burst are
 * played here on the heart and its burst layer; the roll is passed to the count.
 */
function useLikeMotion(shown: LikeShown, heart: RefObject<HTMLSpanElement | null>, burst: RefObject<HTMLSpanElement | null>) {
  const [state, setState] = useState<{ shown: LikeShown; motion: LikeMotion; from: number; id: number }>({
    shown,
    motion: { burst: false, roll: null },
    from: shown.count,
    id: 0,
  });
  if (state.shown.liked !== shown.liked || state.shown.count !== shown.count || state.shown.taps !== shown.taps) {
    setState({ shown, motion: likeMotion(state.shown, shown), from: state.shown.count, id: state.id + 1 });
  }
  const played = useRef(state.id);
  useLayoutEffect(() => {
    if (played.current === state.id) return;
    played.current = state.id;
    if (!state.motion.burst) return;
    play(heart.current, KEYFRAMES.pop, MOTION.pop);
    play(burst.current, KEYFRAMES.burstRing, { ...MOTION.burst, pseudoElement: "::before" });
    play(burst.current, KEYFRAMES.burstParticles, { ...MOTION.burst, pseudoElement: "::after" });
  }, [state, heart, burst]);
  return { roll: state.motion.roll, from: state.from, id: state.id };
}

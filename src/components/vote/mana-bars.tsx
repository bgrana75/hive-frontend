"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

import { Meter } from "@/components/ui/progress";
import {
  LOW_MANA_PERCENT,
  MANA_REGENERATION_SECONDS,
  manaLevelAt,
  RC_REGENERATION_SECONDS,
  timeToFullParts,
  type ManaLevel,
  type ViewerMana,
} from "@/domain/vote/vote";

/** The viewer's two bars at one moment; a bar is null when the chain gave nothing for it. */
export interface ManaLevels {
  voting: ManaLevel | null;
  rc: ManaLevel | null;
}

/** How often the levels are worked out again while the tab is visible (no read: the manabar regenerates by itself). */
const TICK_MS = 30_000;

/** One clock for every bar of the tab: the time, moved on every TICK_MS while visible and someone listens. */
let clockNow = 0;
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;

function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  if (!clockTimer) {
    clockNow = Date.now();
    clockTimer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      clockNow = Date.now();
      clockListeners.forEach((each) => each());
    }, TICK_MS);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}

const noSubscription = () => () => undefined;

/**
 * The levels of `mana` now, worked out again every TICK_MS while the tab is visible, so the bars
 * climb between reads. Null without data or when neither bar has a value.
 */
export function useManaLevels(mana: ViewerMana | null): ManaLevels | null {
  const now = useSyncExternalStore(
    mana ? subscribeClock : noSubscription,
    () => clockNow,
    () => 0,
  );
  if (!mana) return null;
  const seconds = now / 1000;
  const levels = {
    voting: mana.voting ? manaLevelAt(mana.voting, seconds, MANA_REGENERATION_SECONDS) : null,
    rc: mana.rc ? manaLevelAt(mana.rc, seconds, RC_REGENERATION_SECONDS) : null,
  };
  return levels.voting || levels.rc ? levels : null;
}

const ROWS = [
  { key: "voting", label: "votingPower", tone: "voting" },
  { key: "rc", label: "rc", tone: "rc" },
] as const;

const toneOf = (level: ManaLevel, tone: "voting" | "rc") => (level.percent < LOW_MANA_PERCENT ? "low" : tone);

/** "87.42%": two decimals, the reader's number format. */
function useManaPercent() {
  const format = useFormatter();
  return (level: ManaLevel) => format.number(level.percent / 100, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * The two hairline bars under the account menu's avatar (voting power above, Resource Credits
 * below), 3px each. They hang from the bottom of their positioned parent (the 40px avatar button,
 * `relative`), inset to the 32px avatar's width and 2px under it, outside the parent's box: the
 * header's height and the avatar's place do not change. Decorative: the same values are text in
 * the tooltip and at the top of the menu. A low bar (under LOW_MANA_PERCENT) turns destructive.
 */
export function ManaBars({ levels }: { levels: ManaLevels }) {
  return (
    <span className="pointer-events-none absolute inset-x-1 top-[calc(100%-2px)] flex flex-col gap-0.5" data-slot="mana-bars">
      {ROWS.map(({ key, tone }) => {
        const level = levels[key];
        return level ? <Meter key={key} value={level.percent / 100} tone={toneOf(level, tone)} size="hair" decorative /> : null;
      })}
    </span>
  );
}

/** The tooltip's lines over the avatar: "Voting power 87.42%", "Resource credits 63.10%". */
export function ManaTooltipText({ levels }: { levels: ManaLevels }) {
  const t = useTranslations("Mana");
  const percent = useManaPercent();
  return (
    <span className="flex flex-col tabular-nums" data-slot="mana-tooltip">
      {ROWS.map(({ key, label }) => {
        const level = levels[key];
        return level ? <span key={key}>{t("line", { label: t(label), percent: percent(level) })}</span> : null;
      })}
    </span>
  );
}

/**
 * The block at the top of the account menu: each bar's name and exact percent over a 6px bar, and
 * for voting power below 100 % when it is full again ("Full in 1d 4h"). Not interactive; the way
 * touch screens (no hover) see the values.
 */
export function ManaSummary({ levels }: { levels: ManaLevels }) {
  const t = useTranslations("Mana");
  const percent = useManaPercent();
  return (
    <div className="flex flex-col gap-2 px-2.5 py-2 text-xs" data-slot="mana-summary">
      {ROWS.map(({ key, label, tone }) => {
        const level = levels[key];
        if (!level) return null;
        const full = key === "voting" ? timeToFullParts(level.secondsToFull) : null;
        return (
          <div key={key} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-muted-foreground">{t(label)}</span>
              <span className="font-medium tabular-nums">{percent(level)}</span>
            </div>
            <Meter value={level.percent / 100} tone={toneOf(level, tone)} label={t(label)} />
            {full ? <span className="text-muted-foreground tabular-nums">{t("fullIn", full)}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

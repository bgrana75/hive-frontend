"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { currentFreshList, subscribeFreshLists } from "@/components/list/fresh-registry";
import { BrandMarkIcon } from "@/components/ui/icons";

import { isStandalone } from "./install-store";
import { PULL, pullOffset, pullRefreshes, readPull } from "./pull-rules";

const COARSE_POINTER = "(pointer: coarse)";
const hasList = () => currentFreshList() !== null;
const never = () => false;
const noSubscription = () => () => {};
/** The installed app on a touch screen (false on the server and while hydrating). */
const installedOnTouch = () => isStandalone() && typeof window.matchMedia === "function" && window.matchMedia(COARSE_POINTER).matches;

/**
 * Pull to refresh, in the installed app only (docs/PWA.md "Pull to refresh"; browsers have their
 * own): at the very top of a page whose list can show its fresh first page (`useFreshList`
 * registers it), pulling down shows the brand mark under the top bar, and releasing it past the
 * trigger reloads that list's first page through the same path as the "New posts" pill.
 *
 * It never fights the platform: while it is armed, the page's own overscroll (iOS rubber-banding,
 * Android's glow) is turned off by `overscroll-behavior-y: none` on <html> (`data-pull-refresh`), so
 * the listeners stay passive and never cancel a touch; a touch that starts below the top, moves
 * sideways, or starts inside a dialog is left alone (`readPull`). Mounted once in the shell.
 */
export function PullToRefresh() {
  const t = useTranslations("Fresh");
  const armedList = useSyncExternalStore(subscribeFreshLists, hasList, never);
  const installed = useSyncExternalStore(noSubscription, installedOnTouch, never);
  const [refreshing, setRefreshing] = useState(false);
  const indicator = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);

  const armed = installed && armedList;

  useEffect(() => {
    if (!armed) return;
    const root = document.documentElement;
    root.dataset.pullRefresh = "";

    let start: { x: number; y: number; scrollY: number } | null = null;
    let state: "wait" | "pull" | "other" = "other";
    let offset = 0;
    let frame: number | null = null;
    let busy = false;

    const draw = (animate: boolean) => {
      const element = indicator.current;
      if (!element) return;
      element.style.transition = animate ? "transform var(--motion-fade) var(--motion-ease-out), opacity var(--motion-fade)" : "none";
      element.style.transform = `translate(-50%, ${offset - PULL.maxPx / 2}px)`;
      element.style.opacity = String(Math.min(1, offset / PULL.triggerPx));
      if (mark.current) mark.current.style.transform = `rotate(${offset * 3}deg)`;
    };

    const onStart = (event: TouchEvent) => {
      if (busy || event.touches.length !== 1 || window.scrollY > 0) {
        start = null;
        return;
      }
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [data-slot="shorts-feed"]')) {
        start = null;
        return;
      }
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY, scrollY: window.scrollY };
      state = "wait";
      offset = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!start || state === "other") return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (state === "wait") state = readPull(start.scrollY, dx, dy);
      if (state !== "pull") return;
      offset = pullOffset(dy - PULL.decidePx);
      if (frame === null) {
        frame = requestAnimationFrame(() => {
          frame = null;
          draw(false);
        });
      }
    };
    const onEnd = () => {
      if (!start) return;
      start = null;
      if (state !== "pull") return;
      state = "other";
      const refresh = currentFreshList();
      if (!pullRefreshes(offset) || !refresh) {
        offset = 0;
        draw(true);
        return;
      }
      busy = true;
      offset = PULL.triggerPx;
      draw(true);
      setRefreshing(true);
      void refresh().finally(() => {
        busy = false;
        offset = 0;
        draw(true);
        setRefreshing(false);
      });
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      delete root.dataset.pullRefresh;
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [armed]);

  if (!armed) return null;
  return (
    <div
      ref={indicator}
      role="status"
      aria-label={refreshing ? t("refreshing") : undefined}
      data-slot="pull-to-refresh"
      className="pointer-events-none fixed top-[var(--hc-shell-top)] left-1/2 z-20 flex size-10 items-center justify-center rounded-full border border-border bg-card text-brand opacity-0 shadow-popup"
      style={{ transform: `translate(-50%, ${-PULL.maxPx / 2}px)` }}
    >
      <span ref={mark} className={`inline-flex ${refreshing ? "motion-safe:animate-pulse" : ""}`}>
        <BrandMarkIcon className="size-5" />
      </span>
    </div>
  );
}

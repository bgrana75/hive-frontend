"use client";


import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useAutoLoad, type LoadOutcome } from "@/components/list/use-auto-load";
import { Button } from "@/components/ui/button";

export type LoadMoreProps = {
  /** Reads the next page; resolving to its outcome lets auto-loading stop on a failure or a rate limit. */
  onLoadMore?: () => Promise<LoadOutcome> | void;
  /** True while the next page is being fetched. */
  loading?: boolean;
  /** True when there is nothing more to load: shows the end-of-list note instead. */
  done?: boolean;
  /** What the end of the list says instead of "You're all caught up" (where more lives elsewhere). */
  doneNote?: ReactNode;
  /** False: the button only, never loading by itself (lists inside a thread or a sheet). Default true. */
  auto?: boolean;
};

/**
 * The end of an infinite feed. The next page loads by itself as the reader nears the end
 * (`useAutoLoad`); the "Load more" button stays as the fallback: visible while a page loads, after
 * a failure ("Try again") or a rate limit, after a run of pages that added nothing, and where the
 * browser cannot watch the end; otherwise it is kept for keyboard and screen-reader users, shown
 * when focused. Once everything is shown: the end-of-list note. The same height in every state.
 */
export function LoadMore({ onLoadMore, loading = false, done = false, doneNote, auto: autoLoad = true }: LoadMoreProps) {
  const t = useTranslations("UI.loadMore");
  const { sentinel, auto, stopped, press } = useAutoLoad({ onLoadMore, loading, done, enabled: autoLoad });
  return (
    <div ref={sentinel} className="flex min-h-14 items-center justify-center py-2" aria-live="polite">
      {done ? (
        (doneNote ?? <p className="text-sm text-muted-foreground">{t("done")}</p>)
      ) : (
        <span className={auto && !loading ? "sr-only focus-within:not-sr-only" : "contents"}>
          <Button variant="secondary" loading={loading} onClick={press}>
            {loading ? t("loading") : stopped === "failed" || stopped === "rate-limited" ? t("retry") : t("label")}
          </Button>
        </span>
      )}
    </div>
  );
}

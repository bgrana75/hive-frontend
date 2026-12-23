"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import type { UserRef } from "@/domain/user/user";

export type ReactionListProps = {
  /** Above the list (the voters' sort tabs). */
  header?: ReactNode;
  status: "loading" | "ready" | "error";
  /** No rows to show. */
  empty: boolean;
  hasMore: boolean;
  loadingMore?: boolean;
  onMore: () => void;
  onRetry: () => void;
  /** The list's accessible name ("Voters"), and the empty and error texts. */
  listLabel: string;
  emptyText: string;
  errorText: string;
  /** Changing it scrolls back to the top (a new sort). */
  scrollKey?: string;
  /** Under the list (the voters' note on shares). */
  footer?: ReactNode;
  /** The rows: `ReactionRow`s. */
  children: ReactNode;
};

/**
 * The body of a "who did it" list (who voted, who liked; built, not yet approved): skeleton while
 * loading, the error with "Try again", the empty text, or the rows in a scroll area of fixed height
 * (320px; half the screen on phones) with "Show more" for the next page. Shown in a `PopoverSheet`
 * by the reaction's count button. Presentational; `useReactionPages` loads it.
 */
export function ReactionList({ header, status, empty, hasMore, loadingMore = false, onMore, onRetry, listLabel, emptyText, errorText, scrollKey, footer, children }: ReactionListProps) {
  const t = useTranslations("Reactions");
  return (
    <div className="flex min-w-0 flex-col gap-3" data-slot="reaction-list">
      {header}
      {status === "error" ? (
        <ErrorState
          title={errorText}
          action={
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {t("retry")}
            </Button>
          }
        />
      ) : status === "loading" ? (
        <div className="flex flex-col gap-2" aria-busy aria-label={t("loading")}>
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-8 w-full" />
          ))}
        </div>
      ) : empty ? (
        <p className="py-4 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div key={scrollKey} className="-mx-1 max-h-80 overflow-y-auto px-1 max-sm:max-h-[50dvh]">
          <ul aria-label={listLabel} className="flex flex-col">
            {children}
          </ul>
          {hasMore ? (
            <div className="flex justify-center pt-2">
              <Button variant="secondary" size="sm" onClick={onMore} loading={loadingMore}>
                {t("more")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {footer}
    </div>
  );
}

/** One account in a reaction list: avatar, @name (link to the profile), "You ·" for the viewer, when, and what is specific (`children`, at the end). */
export function ReactionRow({ user, mine, date, reference, children }: { user: UserRef; mine: boolean; date: string; reference: string; children?: ReactNode }) {
  const t = useTranslations("Reactions");
  return (
    <li className="flex items-center gap-2.5 border-b border-border py-2 last:border-b-0" data-account={user.name}>
      <UserAvatar user={user} size="xs" decorative />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">
          <UserLink user={user} />
        </span>
        <span className="text-xs text-muted-foreground">
          {mine ? <span className="font-semibold text-foreground">{t("you")} </span> : null}
          <RelativeTime date={date} reference={reference} />
        </span>
      </div>
      {children}
    </li>
  );
}

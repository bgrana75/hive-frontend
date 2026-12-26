"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { usePagedList } from "@/components/list/use-paged-list";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { DelegationIcon, IncomingIcon, OutgoingIcon, RewardIcon } from "@/components/ui/icons";
import { LoadMore } from "@/components/ui/load-more";
import { LinkTabs } from "@/components/ui/nav";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import { routes } from "@/config/routes";
import { formatAmountWithSymbol, HISTORY_FILTER_NAMES, type HistoryEntry, type HistoryFilter, type HistoryPage } from "@/domain/wallet/wallet";
import { loadMoreWalletHistory } from "@/domain/wallet/wallet.actions";

import { useWalletDate } from "./use-wallet-date";

const SIGN = { in: "+", out: "−", none: "" } as const;

/**
 * An account's financial history, newest first: the type filter (links, so a filter is a URL),
 * the entries, then "Load more" (older pages by the account's operation sequence number).
 * Memos are shown as plain text only; encrypted ones as "encrypted".
 */
export function WalletHistory({ account, filter, initialPage }: { account: string; filter: HistoryFilter; initialPage: HistoryPage }) {
  const t = useTranslations("WalletPage.history");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: `wallet:${account}:${filter}`,
    initialPage,
    nextCursor: (page: HistoryPage) => page.cursor,
    load: (cursor) => loadMoreWalletHistory(account, filter, cursor),
    errorMessage: t("loadMoreError"),
  });
  const entries = pages.flatMap((page) => page.entries.map((entry) => ({ entry, reference: page.asOf })));

  return (
    <Card as="section" flushOnPhone aria-labelledby="wallet-history-title" data-slot="wallet-history">
      <CardTitle id="wallet-history-title">{t("title")}</CardTitle>
      <HistoryFilters account={account} filter={filter} />
      {entries.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t(filter === "all" ? "empty.description" : "empty.filtered")} />
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-border" data-slot="history-entries">
            {entries.map(({ entry, reference }) => (
              <HistoryRow key={entry.id} entry={entry} reference={reference} />
            ))}
          </ul>
          <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
        </>
      )}
    </Card>
  );
}

/**
 * The type filter, as links (`?history=…`), so each filter has a URL and works without JavaScript:
 * small link tabs, the profile tabs' secondary look (as the Posts tab's view), one line that
 * scrolls sideways on a phone.
 */
export function HistoryFilters({ account, filter }: { account: string; filter: HistoryFilter }) {
  const t = useTranslations("WalletPage.history");
  const tabs = HISTORY_FILTER_NAMES.map((name) => ({ value: name, href: routes.userWallet(account, name === "all" ? undefined : name), label: t(`filters.${name}`) }));
  return <LinkTabs label={t("filterLabel")} tabs={tabs} current={filter} size="sm" overflow="scroll" />;
}

function HistoryRow({ entry, reference }: { entry: HistoryEntry; reference: string }) {
  const t = useTranslations("WalletPage.history");
  const locale = useLocale();
  const dateOf = useWalletDate();
  const direction = entry.amounts.find((amount) => amount.sign !== "none")?.sign ?? "none";
  const Icon =
    entry.kind.endsWith("reward") || entry.kind === "interest" || entry.kind === "claim"
      ? RewardIcon
      : direction === "in"
        ? IncomingIcon
        : direction === "out"
          ? OutgoingIcon
          : DelegationIcon;
  return (
    <li className="flex items-start gap-3 py-2.5" data-slot="history-entry" data-kind={entry.kind}>
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-4">
        <Icon aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="text-sm">
            {t(`kinds.${entry.kind}`)}
            {entry.counterpart ? (
              <>
                {" "}
                <UserLink user={entry.counterpart} variant="byline" />
              </>
            ) : null}
          </p>
          <span className="flex flex-col items-end text-sm tabular-nums">
            {entry.amounts.map((amount) => (
              <span key={`${amount.symbol}-${amount.units}`} className={amount.sign === "in" ? "font-semibold text-payout" : "font-semibold"}>
                {SIGN[amount.sign] ? `${SIGN[amount.sign]} ` : null}
                {formatAmountWithSymbol(amount, locale)}
              </span>
            ))}
          </span>
        </div>
        {entry.memo.kind === "text" ? (
          <p className="text-[13px] break-words whitespace-pre-wrap text-muted-foreground" data-slot="history-memo">
            {entry.memo.text}
          </p>
        ) : entry.memo.kind === "encrypted" ? (
          <p className="text-[13px] text-muted-foreground italic">{t("encryptedMemo")}</p>
        ) : null}
        {entry.postUrl ? (
          <Link href={entry.postUrl} className="focus-ring w-fit rounded-sm text-[13px] text-muted-foreground hover:text-foreground hover:underline">
            {t("forPost")}
          </Link>
        ) : null}
        <span className="text-xs text-muted-foreground" title={dateOf(entry.at)}>
          <RelativeTime date={entry.at} reference={reference} />
        </span>
      </div>
    </li>
  );
}

/** The history while it fails to load: the filter stays, the message explains. */
export function WalletHistoryError({ account, filter }: { account: string; filter: HistoryFilter }) {
  const t = useTranslations("WalletPage.history");
  return (
    <Card as="section" flushOnPhone data-slot="wallet-history">
      <CardTitle>{t("title")}</CardTitle>
      <HistoryFilters account={account} filter={filter} />
      <EmptyState title={t("error.title")} description={t("error.description")} />
    </Card>
  );
}

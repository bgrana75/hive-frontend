import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { cache, Suspense } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";
import { WalletHeading } from "@/components/wallet/wallet-heading";
import { WalletHistory, WalletHistoryError } from "@/components/wallet/wallet-history";
import { WalletHistorySkeleton } from "@/components/wallet/wallet-history-skeleton";
import { WalletOverview, WalletOverviewSkeleton } from "@/components/wallet/wallet-overview";
import { routes } from "@/config/routes";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { toUserRef } from "@/domain/user/user";
import { isHistoryFilter, type HistoryFilter } from "@/domain/wallet/wallet";
import { getWallet, getWalletHistory } from "@/domain/wallet/wallet.data";

type Props = PageProps<"/user/[account]/wallet">;

/** One read per request for the heading, the cards and the metadata. */
const loadWallet = cache((account: string) => getWallet(account));

/**
 * An account's wallet (`/@account/wallet`), public: balances, Hive Power, savings, rewards,
 * delegations and the financial history. The owner also gets the money actions, each signed in
 * their own wallet with the active key. The frame paints at once; balances and history stream in
 * separately, so a slow history never holds up the balances.
 */
export default async function WalletPage({ params, searchParams }: Props) {
  const t = await getTranslations("WalletPage");
  return (
    <PageLayout>
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense fallback={<WalletOverviewSkeleton />}>
          <Balances params={params} />
        </Suspense>
      </ErrorBoundary>
      <Suspense fallback={<WalletHistorySkeleton />}>
        <History params={params} searchParams={searchParams} />
      </Suspense>
    </PageLayout>
  );
}

/** The account of the URL: another case moves to the lower-case name; an invalid name is a 404. */
async function accountOf(params: Props["params"]): Promise<string> {
  const { account } = await params;
  const name = decodeURIComponent(account).replace(/^@/, "");
  const lower = name.toLowerCase();
  if (lower !== name) permanentRedirect(routes.userWallet(lower));
  if (!isAccountName(name)) notFound();
  return name;
}

async function Balances({ params }: Pick<Props, "params">) {
  const account = await accountOf(params);
  const wallet = await loadWallet(account);
  if (!wallet) notFound();
  return (
    <>
      <WalletHeading user={toUserRef(account)} wallet={wallet} />
      <WalletOverview wallet={wallet} />
    </>
  );
}

async function History({ params, searchParams }: Props) {
  const account = await accountOf(params);
  const { history } = await searchParams;
  const filter: HistoryFilter = isHistoryFilter(history) ? history : "all";
  const page = await getWalletHistory(account, filter, null).catch(() => null);
  return page ? <WalletHistory key={filter} account={account} filter={filter} initialPage={page} /> : <WalletHistoryError account={account} filter={filter} />;
}

/** "@name's wallet", not indexed (balances change by the minute and are not content). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { account } = await params;
  const t = await getTranslations("WalletPage");
  const name = decodeURIComponent(account).replace(/^@/, "").toLowerCase();
  return {
    title: isAccountName(name) ? t("metaTitle", { name }) : t("title"),
    robots: { index: false },
    alternates: isAccountName(name) ? { canonical: routes.userWallet(name) } : undefined,
  };
}

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { SignInToSee } from "@/components/auth/sign-in-to-see";

import { UnavailableState } from "@/components/shell/unavailable-state";
import { profileAccount, profileMetadata, ProfileTabFrame } from "@/components/user/profile-page";
import { WalletHistory, WalletHistoryError } from "@/components/wallet/wallet-history";
import { WalletHistorySkeleton } from "@/components/wallet/wallet-history-skeleton";
import { WalletOverview, WalletOverviewSkeleton } from "@/components/wallet/wallet-overview";
import { isHistoryFilter, type HistoryFilter } from "@/domain/wallet/wallet";
import { readsChainInBrowser } from "@/domain/source/source.data";
import { getWallet, getWalletHistory } from "@/domain/wallet/wallet.data";

type Props = PageProps<"/[locale]/user/[account]/wallet">;

/** The profile's title and card for the Wallet section, not indexed (balances change by the minute and are not content). */
export const generateMetadata = ({ params }: Props) => profileMetadata(params, "wallet");

/**
 * A profile's Wallet tab (`/@account/wallet`), public: the estimated value, balances, Hive Power,
 * savings, rewards, delegations and the financial history. The owner also gets the money actions,
 * each signed in their own wallet with the active key. Balances and history stream in separately,
 * each in its own frame, so a slow or failing history never holds up the balances.
 */
export default function ProfileWalletPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<WalletOverviewSkeleton />}>
      <Wallet params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * The wallet, or for an anonymous reader the Log in state: its eight Hive API reads are not made on
 * the server for them, nor yet in their browser (docs/HAFSQL_NOTES.md §20).
 */
async function Wallet({ params, searchParams }: Props) {
  if (await readsChainInBrowser()) return <SignInToSee />;
  const t = await getTranslations("WalletPage");
  return (
    <>
      <ProfileTabFrame error={{ title: t("error.title"), description: t("error.description") }} fallback={<WalletOverviewSkeleton />}>
        <Balances params={params} />
      </ProfileTabFrame>
      <ProfileTabFrame error={{ title: t("history.error.title"), description: t("history.error.description") }} fallback={<WalletHistorySkeleton />}>
        <History params={params} searchParams={searchParams} />
      </ProfileTabFrame>
    </>
  );
}

async function Balances({ params }: Pick<Props, "params">) {
  const account = await profileAccount(params, "wallet");
  const wallet = await getWallet(account);
  if (!wallet) notFound();
  if (wallet === "unavailable") return <UnavailableState messages="WalletPage" />;
  return <WalletOverview wallet={wallet} />;
}

async function History({ params, searchParams }: Props) {
  const account = await profileAccount(params, "wallet");
  const { history } = await searchParams;
  const filter: HistoryFilter = isHistoryFilter(history) ? history : "all";
  const page = await getWalletHistory(account, filter, null).catch(() => null);
  return page ? <WalletHistory key={filter} account={account} filter={filter} initialPage={page} /> : <WalletHistoryError account={account} filter={filter} />;
}

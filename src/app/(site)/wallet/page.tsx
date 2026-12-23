import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PageLayout } from "@/components/shell/page-layout";
import { WalletOverviewSkeleton } from "@/components/wallet/wallet-overview";
import { routes } from "@/config/routes";
import { verifySession } from "@/domain/session/session.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("WalletPage");
  return { title: t("title"), robots: { index: false } };
}

/** `/wallet`: your own wallet. Login required; then it moves to `/@you/wallet`. */
export default function OwnWalletPage() {
  return (
    <PageLayout>
      <Suspense fallback={<WalletOverviewSkeleton />}>
        <ToOwnWallet />
      </Suspense>
    </PageLayout>
  );
}

async function ToOwnWallet(): Promise<null> {
  const session = await verifySession(routes.wallet());
  redirect(routes.userWallet(session.account));
}

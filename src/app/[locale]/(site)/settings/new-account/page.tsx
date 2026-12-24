import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { CreateAccountPanel } from "@/components/account-creation/create-account-panel";
import { CreateAccountSkeleton } from "@/components/account-creation/create-account-skeleton";
import { PageLayout } from "@/components/shell/page-layout";
import { EmptyState } from "@/components/ui/empty";
import { routes } from "@/config/routes";
import { getCreationStatus } from "@/domain/account-creation/account-creation.data";
import { verifyGoogleSignIn } from "@/domain/session/session.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("AccountCreation");
  return { title: t("title"), robots: { index: false } };
}

/**
 * A new Hive account for a Google sign-in without one (docs/AUTH.md §10). Login required (proxy.ts
 * redirects optimistically; the page checks again). Static shell; the person's own status streams in.
 */
export default function NewAccountPage() {
  return (
    <PageLayout>
      <Suspense fallback={<CreateAccountSkeleton />}>
        <NewAccount />
      </Suspense>
    </PageLayout>
  );
}

async function NewAccount() {
  const google = await verifyGoogleSignIn(routes.newAccount());
  const t = await getTranslations("AccountCreation");
  if (!google) return <EmptyState title={t("title")} description={t("googleOnly")} />;
  const status = await getCreationStatus(google).catch(() => null);
  if (!status) return <EmptyState title={t("title")} description={t("errors.unavailable")} />;
  return <CreateAccountPanel initial={status} recentSignIn={google.recentSignIn} />;
}

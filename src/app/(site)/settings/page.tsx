import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { AccountSettings, AccountSettingsSkeleton } from "@/components/auth/account-settings";
import { PageLayout } from "@/components/shell/page-layout";
import { routes } from "@/config/routes";
import { verifyLinkSettings } from "@/domain/session/session.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title"), robots: { index: false } };
}

/** Account settings: sign-in and link, how actions are signed, devices. Static shell; the user's part streams in. */
export default function SettingsPage() {
  return (
    <PageLayout>
      <Suspense fallback={<AccountSettingsSkeleton />}>
        <Settings />
      </Suspense>
    </PageLayout>
  );
}

async function Settings() {
  return <AccountSettings settings={await verifyLinkSettings(routes.settings())} />;
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { PageLayout } from "@/components/shell/page-layout";
import { BrowserAccountPage } from "@/components/user/browser-account-page";

/**
 * The profile shell (docs/HAFSQL_NOTES.md §20): fully static, served by the proxy in place of the
 * profile of an account with nothing in our mirror, for an anonymous reader. The browser reads the
 * account named in the address bar from public Hive API nodes. Never indexed.
 */
export default function AccountShellPage() {
  return (
    <PageLayout>
      <BrowserAccountPage />
    </PageLayout>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("ChainRead");
  return { title: t("shellTitle"), robots: { index: false, follow: true } };
}

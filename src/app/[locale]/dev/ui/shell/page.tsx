import type { Metadata } from "next";
import { useTranslations } from "next-intl";

import { AppShell } from "@/components/shell/app-shell";
import { PageLayout, PageTitle } from "@/components/shell/page-layout";

import { LoggedInDemo } from "../demos";

/** Shown on the deployed server for design checks, never indexed. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The shell as a logged-in reader sees it (the top bar's Alerts and avatar menu with Wallet, the left
 * navigation's "You" group with Wallet, the phone tab bar's profile), with a sample viewer for this page only: no session exists. The widths of the logged-in
 * top bar are checked here, in every language, at the window's own width.
 */
export default function LoggedInShellDemoPage() {
  const t = useTranslations("DevUi.labels");
  return (
    <LoggedInDemo account="photographylover">
      <AppShell>
        <PageLayout>
          <PageTitle>{t("shellLoggedIn")}</PageTitle>
        </PageLayout>
      </AppShell>
    </LoggedInDemo>
  );
}

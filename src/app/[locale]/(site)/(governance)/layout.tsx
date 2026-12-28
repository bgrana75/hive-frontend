import { getTranslations } from "next-intl/server";

import { GovernanceTabs } from "@/components/governance/governance-tabs";
import { GovernanceViewerProvider } from "@/components/governance/governance-viewer";
import { PageLayout, PageTitle } from "@/components/shell/page-layout";

/**
 * Governance (`/witnesses`, `/proposals`): the title, a line on what it is, the two tabs, then the
 * tab's page. The viewer's own votes are read once here, in the browser, for both tabs.
 */
export default async function GovernanceLayout({ children }: LayoutProps<"/[locale]">) {
  const t = await getTranslations("Governance");
  return (
    <PageLayout>
      <div className="flex flex-col gap-3 px-3 pt-3 sm:px-0 sm:pt-0">
        <PageTitle>{t("title")}</PageTitle>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        <GovernanceTabs />
      </div>
      <GovernanceViewerProvider>{children}</GovernanceViewerProvider>
    </PageLayout>
  );
}

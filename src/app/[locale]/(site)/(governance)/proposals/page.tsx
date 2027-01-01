import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { FundingCard, FundingCardSkeleton } from "@/components/governance/funding-card";
import { ProposalList, ProposalListSkeleton, ProposalTabs } from "@/components/governance/proposal-list";
import { QueryBoundary } from "@/components/shell/query-boundary";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { UnavailableState } from "@/components/shell/unavailable-state";
import { ErrorBoundary } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { parseProposalTab } from "@/domain/governance/governance";
import { getFundingFacts, getProposalPage } from "@/domain/governance/governance.data";

type Props = PageProps<"/[locale]/proposals">;

/**
 * Governance → Proposals: the day's budget and the funding line, the status tabs (`?status=`), then
 * the tab's proposals by votes. The tab's list sits in a QueryBoundary, so a new tab shows its
 * skeleton at the press.
 */
export default async function ProposalsPage({ searchParams }: Props) {
  const t = await getTranslations("Governance.proposals");
  return (
    <>
      <Suspense fallback={<FundingCardSkeleton />}>
        <Funding />
      </Suspense>
      <div className="px-3 sm:px-0">
        <Suspense fallback={<ProposalTabs tab={null} />}>
          <TabsFromParams searchParams={searchParams} />
        </Suspense>
      </div>
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <QueryBoundary params={["status"]} fallback={<ProposalListSkeleton />}>
          <Proposals searchParams={searchParams} />
        </QueryBoundary>
      </ErrorBoundary>
    </>
  );
}

async function Funding() {
  return <FundingCard facts={await getFundingFacts()} />;
}

async function TabsFromParams({ searchParams }: Pick<Props, "searchParams">) {
  return <ProposalTabs tab={parseProposalTab((await searchParams).status)} />;
}

async function Proposals({ searchParams }: Pick<Props, "searchParams">) {
  const tab = parseProposalTab((await searchParams).status);
  const page = await getProposalPage(tab, null);
  return page ? <ProposalList key={tab} tab={tab} initialPage={page} /> : <UnavailableState messages="Governance.proposals" />;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Governance.proposals");
  return { title: t("title"), description: t("description"), alternates: await seoAlternates(routes.proposals(), "localised") };
}

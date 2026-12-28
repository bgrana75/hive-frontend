"use client";

import { useTranslations } from "next-intl";

import { usePagedList } from "@/components/list/use-paged-list";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import { PROPOSAL_TABS, type ProposalPage, type ProposalTab } from "@/domain/governance/governance";
import { loadMoreProposals } from "@/domain/governance/governance.actions";

import { GovernanceRowsSkeleton } from "./governance-skeletons";
import { ProposalRow } from "./proposal-row";

/** Active / Upcoming / Expired / All, in the URL (`?status=`); `tab` null while the page does not know it yet. */
export function ProposalTabs({ tab }: { tab: ProposalTab | null }) {
  const t = useTranslations("Governance.proposals");
  const tabs = PROPOSAL_TABS.map((value) => ({ value, href: routes.proposals(value), label: t(`tabs.${value}`) }));
  return <LinkTabs label={t("tabsLabel")} tabs={tabs} current={tab} size="sm" />;
}

/**
 * The proposals of a tab, most votes first, with the return proposal drawn as the funding line where
 * it falls (Active and All); the next pages through Load more (the shared remembered pages).
 */
export function ProposalList({ tab, initialPage }: { tab: ProposalTab; initialPage: ProposalPage }) {
  const t = useTranslations("Governance.proposals");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey: `governance:proposals:${tab}`,
    initialPage,
    nextCursor: (page) => page.cursor,
    load: (cursor) => loadMoreProposals(tab, cursor),
    errorMessage: t("loadError"),
  });
  const proposals = pages.flatMap((page) => page.proposals);

  if (proposals.length === 0) {
    return (
      <div className="px-3 sm:px-0">
        <EmptyState title={t("empty.title")} description={t("empty.description")} />
      </div>
    );
  }

  return (
    <Card flushOnPhone>
      <ul aria-label={t(`tabs.${tab}`)} className="flex flex-col divide-y divide-border">
        {proposals.map((proposal) => (
          <ProposalRow key={proposal.id} proposal={proposal} />
        ))}
      </ul>
      <LoadMore onLoadMore={loadMore} loading={loading} done={done} />
    </Card>
  );
}

/** The proposals while a tab loads. */
export function ProposalListSkeleton() {
  const t = useTranslations("Governance.proposals");
  return <GovernanceRowsSkeleton label={t("loading")} />;
}

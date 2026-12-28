"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { FundingFacts, ProposalPage, ViewerGovernance, WitnessPage } from "@/domain/governance/governance";

import { FundingCard } from "./funding-card";
import { GovernanceViewerProvider, type ViewerGovernanceState } from "./governance-viewer";
import { ProposalList } from "./proposal-list";
import { WitnessList } from "./witness-list";
import { WitnessViewerCard } from "./witness-viewer-card";

/**
 * /dev/ui: the governance views in each viewer state (logged out, loading, unreadable, voting, with
 * a proxy) over sample lists. Vote buttons open the real wallet dialog, which asks for a wallet.
 */
export function GovernanceDemo({ witnesses, proposals, funding }: { witnesses: WitnessPage; proposals: ProposalPage; funding: FundingFacts }) {
  const t = useTranslations("DevUi.labels");
  const voter: ViewerGovernance = {
    account: "demo",
    witnessVotes: [witnesses.witnesses[1]?.account.name ?? "gtg"],
    proxy: null,
    proposalVotes: [proposals.proposals[0]?.id ?? 0],
  };
  const states: { label: string; state: ViewerGovernanceState }[] = [
    { label: t("governanceLoggedOut"), state: { status: "logged-out" } },
    { label: t("governanceLoading"), state: { status: "loading" } },
    { label: t("governanceError"), state: { status: "error" } },
    { label: t("governanceVoting"), state: { status: "ready", governance: voter } },
    { label: t("governanceProxy"), state: { status: "ready", governance: { ...voter, witnessVotes: [], proxy: "blocktrades" } } },
  ];
  return (
    <>
      {states.map(({ label, state }) => (
        <Block key={label} label={label}>
          <GovernanceViewerProvider demoState={state}>
            <WitnessViewerCard />
          </GovernanceViewerProvider>
        </Block>
      ))}
      <Block label={t("governanceWitnesses")}>
        <GovernanceViewerProvider demoState={states[3].state}>
          <WitnessList initialPage={witnesses} />
        </GovernanceViewerProvider>
      </Block>
      <Block label={t("governanceProposals")}>
        <GovernanceViewerProvider demoState={states[3].state}>
          <div className="flex flex-col gap-3">
            <FundingCard facts={funding} />
            <FundingCard facts={{ thresholdHp: null, dailyBudget: null }} />
            <ProposalList tab="all" initialPage={proposals} />
          </div>
        </GovernanceViewerProvider>
      </Block>
    </>
  );
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
      {children}
    </div>
  );
}

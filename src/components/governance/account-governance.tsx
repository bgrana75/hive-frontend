"use client";

import { useTranslations } from "next-intl";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { UserLink } from "@/components/user/user-link";
import { toUserRef } from "@/domain/user/user";

import { GovernanceRowsSkeleton } from "./governance-skeletons";
import { GovernanceViewerProvider } from "./governance-viewer";
import { ProposalRow } from "./proposal-row";
import { WitnessRow } from "./witness-row";

/**
 * A profile's Governance tab: whom the account votes for as witness (with rank and facts), or the
 * proxy its votes follow, and the proposals it supports, ended ones included. Both read by the
 * reader's browser from public nodes (src/client-chain/governance-reads.ts), for every reader, so the
 * server makes no chain read for this tab. The rows are the governance pages' own, so a logged-in
 * viewer can vote from here too (their own votes come from the governance viewer state).
 */
export function AccountGovernance({ account }: { account: string }) {
  return (
    <GovernanceViewerProvider>
      <div className="flex flex-col gap-4">
        <AccountWitnessVotesCard account={account} />
        <AccountProposalVotesCard account={account} />
      </div>
    </GovernanceViewerProvider>
  );
}

function AccountWitnessVotesCard({ account }: { account: string }) {
  const t = useTranslations("Profile.governance.witnesses");
  const read = useChainRead(`witness-votes:${account}`, async () => (await import("@/client-chain/governance-reads")).readAccountWitnessVotes(account));
  if (read.status === "loading") return <GovernanceRowsSkeleton label={t("loading")} />;
  if (read.status === "failed" || read.status === "missing") return <ChainReadFailed retry={read.retry} />;
  const { proxy, witnesses } = read.value;
  return (
    <Card as="section" flushOnPhone aria-labelledby="account-witness-votes">
      <CardTitle id="account-witness-votes">{t("title", { count: witnesses.witnesses.length })}</CardTitle>
      {proxy ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold">{t.rich("proxy", { name: account, proxy, link: () => <UserLink user={toUserRef(proxy)} variant="strong" /> })}</p>
          <CardDescription>{t("proxyExplain")}</CardDescription>
        </div>
      ) : witnesses.witnesses.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.description", { name: account })} />
      ) : (
        <ul aria-label={t("label", { name: account })} className="flex flex-col divide-y divide-border">
          {witnesses.witnesses.map((witness) => (
            <WitnessRow key={witness.account.name} witness={witness} asOf={witnesses.asOf} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function AccountProposalVotesCard({ account }: { account: string }) {
  const t = useTranslations("Profile.governance.proposals");
  const read = useChainRead(`proposal-votes:${account}`, async () => (await import("@/client-chain/governance-reads")).readAccountProposalVotes(account));
  if (read.status === "loading") return <GovernanceRowsSkeleton label={t("loading")} />;
  if (read.status === "failed" || read.status === "missing") return <ChainReadFailed retry={read.retry} />;
  const proposals = read.value;
  return (
    <Card as="section" flushOnPhone aria-labelledby="account-proposal-votes">
      <CardTitle id="account-proposal-votes">{t("title", { count: proposals.length })}</CardTitle>
      {proposals.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.description", { name: account })} />
      ) : (
        <>
          <CardDescription>{t("hint")}</CardDescription>
          <ul aria-label={t("label", { name: account })} className="flex flex-col divide-y divide-border">
            {proposals.map((proposal) => (
              <ProposalRow key={proposal.id} proposal={proposal} />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

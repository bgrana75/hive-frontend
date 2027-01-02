"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ChainReadFailed } from "@/components/chain/chain-read-failed";
import { useChainRead } from "@/components/chain/use-chain-read";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProfileTabControls } from "@/components/user/profile-post-views";
import { UserLink } from "@/components/user/user-link";
import { groupProposals, type Proposal } from "@/domain/governance/governance";
import { toUserRef } from "@/domain/user/user";

import { GovernanceRowsSkeleton } from "./governance-skeletons";
import { GovernanceViewerProvider, type ViewerGovernanceLoader } from "./governance-viewer";
import { ProposalRow } from "./proposal-row";
import { WitnessRow } from "./witness-row";

const VIEWS = ["witnesses", "proposals"] as const;
type View = (typeof VIEWS)[number];

/**
 * A profile's Governance tab: two in-page views (Tabs, no URL of their own), Witnesses (default:
 * whom the account votes for as witness, with rank and facts, or the proxy its votes follow) and
 * Proposals (the proposals it supports, ended ones included), each with its count once read. Each
 * view reads its data when first shown and keeps it when the other is opened. Both read by the
 * reader's browser from public nodes (src/client-chain/governance-reads.ts), for every reader, so
 * the server makes no chain read for this tab. The rows are the governance pages' own, so a
 * logged-in viewer can vote from here too (their own votes come from the governance viewer state).
 */
export function AccountGovernance({ account, loadViewer }: { account: string; /** Tests: the viewer's governance state. */ loadViewer?: ViewerGovernanceLoader }) {
  const t = useTranslations("Profile.governance");
  const format = useFormatter();
  const [view, setView] = useState<View>("witnesses");
  const [opened, setOpened] = useState<ReadonlySet<View>>(() => new Set(["witnesses"]));
  const [counts, setCounts] = useState<Partial<Record<View, number>>>({});
  const choose = (next: View) => {
    setView(next);
    setOpened((current) => (current.has(next) ? current : new Set([...current, next])));
  };
  const counted = (key: View) => (count: number) => setCounts((current) => (current[key] === count ? current : { ...current, [key]: count }));
  return (
    <GovernanceViewerProvider load={loadViewer}>
      <Tabs value={view} onValueChange={(value) => choose(value === "proposals" ? "proposals" : "witnesses")}>
        <div className="flex flex-col gap-3">
          <ProfileTabControls>
            <TabsList aria-label={t("views.label")}>
              {VIEWS.map((key) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  size="sm"
                  aria-label={counts[key] === undefined ? undefined : t("views.withCount", { view: t(`views.${key}`), count: format.number(counts[key]) })}
                >
                  {t(`views.${key}`)}
                  {counts[key] === undefined ? null : <span className="text-muted-foreground tabular-nums">{format.number(counts[key])}</span>}
                </TabsTrigger>
              ))}
            </TabsList>
          </ProfileTabControls>
          <TabsContent value="witnesses" keepMounted>
            <AccountWitnessVotesCard account={account} onCount={counted("witnesses")} />
          </TabsContent>
          <TabsContent value="proposals" keepMounted>
            {opened.has("proposals") ? <AccountProposalVotesCard account={account} onCount={counted("proposals")} /> : null}
          </TabsContent>
        </div>
      </Tabs>
    </GovernanceViewerProvider>
  );
}

/** Tells the tab row a view's count once its read is in. */
function useReportCount(count: number | null, onCount: (count: number) => void) {
  useEffect(() => {
    if (count !== null) onCount(count);
  }, [count, onCount]);
}

function AccountWitnessVotesCard({ account, onCount }: { account: string; onCount: (count: number) => void }) {
  const t = useTranslations("Profile.governance.witnesses");
  const read = useChainRead(`witness-votes:${account}`, async () => (await import("@/client-chain/governance-reads")).readAccountWitnessVotes(account));
  // Under a proxy the account has no witness votes of its own: no count.
  useReportCount(read.status === "found" && !read.value.proxy ? read.value.witnesses.witnesses.length : null, onCount);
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

function AccountProposalVotesCard({ account, onCount }: { account: string; onCount: (count: number) => void }) {
  const t = useTranslations("Profile.governance.proposals");
  const read = useChainRead(`proposal-votes:${account}`, async () => (await import("@/client-chain/governance-reads")).readAccountProposalVotes(account));
  useReportCount(read.status === "found" ? read.value.length : null, onCount);
  if (read.status === "loading") return <GovernanceRowsSkeleton label={t("loading")} />;
  if (read.status === "failed" || read.status === "missing") return <ChainReadFailed retry={read.retry} />;
  const proposals = read.value;
  if (proposals.length === 0) {
    return (
      <Card as="section" flushOnPhone aria-labelledby="account-proposal-votes">
        <CardTitle id="account-proposal-votes">{t("title", { count: 0 })}</CardTitle>
        <EmptyState title={t("empty.title")} description={t("empty.description", { name: account })} />
      </Card>
    );
  }
  const { current, past } = groupProposals(proposals);
  return (
    <div className="flex flex-col gap-4">
      <ProposalGroupCard id="account-proposals-current" title={t("current.title", { count: current.length })} label={t("current.label", { name: account })} empty={t("current.empty", { name: account })} proposals={current} />
      <ProposalGroupCard
        id="account-proposals-past"
        title={t("past.title", { count: past.length })}
        label={t("past.label", { name: account })}
        empty={t("past.empty", { name: account })}
        proposals={past}
        hint={t("hint")}
        collapseAfter={PAST_SHOWN}
      />
    </div>
  );
}

/** Past proposals listed before "Show all". */
const PAST_SHOWN = 10;

/** One group of a profile's supported proposals: its heading with the count, the rows (the first few, then "Show all"), or a line when empty. */
function ProposalGroupCard({
  id,
  title,
  label,
  empty,
  proposals,
  hint,
  collapseAfter,
}: {
  id: string;
  title: string;
  label: string;
  empty: string;
  proposals: readonly Proposal[];
  hint?: string;
  collapseAfter?: number;
}) {
  const t = useTranslations("Profile.governance.proposals");
  const [all, setAll] = useState(false);
  const shown = collapseAfter === undefined || all ? proposals : proposals.slice(0, collapseAfter);
  return (
    <Card as="section" flushOnPhone aria-labelledby={id}>
      <CardTitle id={id}>{title}</CardTitle>
      {proposals.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <>
          {hint ? <CardDescription>{hint}</CardDescription> : null}
          <ul aria-label={label} className="flex flex-col divide-y divide-border">
            {shown.map((proposal) => (
              <ProposalRow key={proposal.id} proposal={proposal} />
            ))}
          </ul>
          {shown.length < proposals.length ? (
            <div className="flex justify-center">
              <Button variant="secondary" size="sm" onClick={() => setAll(true)}>
                {t("showAll", { count: proposals.length })}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

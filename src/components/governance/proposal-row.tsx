"use client";

import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import { Badge, type BadgeProps } from "@/components/ui/badge";
import { UserLink } from "@/components/user/user-link";
import { canVoteProposal, type Funding, type Proposal } from "@/domain/governance/governance";
import { formatAmountCompact, formatAmountWithSymbol, type Amount } from "@/domain/wallet/wallet";

import { GovernanceFacts } from "./governance-facts";
import { useGovernanceViewer } from "./governance-viewer";
import { GovernanceVoteButton, VotedBadge } from "./governance-vote-button";

const FUNDING_BADGE: Record<Funding, NonNullable<BadgeProps["variant"]>> = { funded: "primary", partial: "outline", unfunded: "muted" };

/** An amount in a row: compact, the exact one on hover. */
function RowAmount({ amount, message }: { amount: Amount; message: (formatted: string) => string }) {
  const locale = useLocale();
  return <span title={formatAmountWithSymbol(amount, locale)}>{message(formatAmountCompact(amount, locale))}</span>;
}

/**
 * A proposal in the list: id and title (its post on this site), creator and receiver, funding (active
 * ones) or when it starts or ended, the viewer's support, Support / Remove support (not on an ended
 * one: canVoteProposal); then daily pay,
 * period, total and votes. The return proposal is drawn as the funding line instead.
 */
export function ProposalRow({ proposal }: { proposal: Proposal }) {
  const t = useTranslations("Governance.proposals");
  const format = useFormatter();
  const { state, voteProposal } = useGovernanceViewer();
  const voted = state.status === "ready" && state.governance.proposalVotes.includes(proposal.id);
  // Logged out, the press opens the login dialog; while the votes are unknown it waits.
  const disabled = state.status === "loading" || state.status === "error";
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeZone: "UTC" });
  // An ended proposal keeps "Your support" but offers no control (canVoteProposal).
  const button = !canVoteProposal(proposal) ? null : (
    <GovernanceVoteButton
      kind="proposals"
      voted={voted}
      disabled={disabled}
      values={{ id: proposal.id }}
      onPress={() => voteProposal({ id: proposal.id, title: proposal.title }, !voted)}
    />
  );
  const votes = { key: "votes", node: <RowAmount amount={proposal.votesHp} message={(amount) => t("votes", { amount })} /> };

  if (proposal.isReturn) {
    return (
      <li className="-mx-4.5 flex min-w-0 items-center gap-3 border-y border-dashed border-border bg-muted px-4.5 py-3 max-sm:-mx-3 max-sm:px-3" data-slot="proposal-line">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
            {t("returnTitle")}
            {voted ? <VotedBadge kind="proposals" /> : null}
          </span>
          <p className="text-xs text-muted-foreground">{t("returnText")}</p>
          <GovernanceFacts facts={[{ key: "id", node: t("id", { id: proposal.id }) }, votes]} />
        </div>
        {button}
      </li>
    );
  }

  return (
    <li className="flex min-w-0 items-start gap-3 py-3" data-slot="proposal-row" data-funding={proposal.funding ?? undefined}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">{t("id", { id: proposal.id })}</span>
          <Link href={proposal.postUrl} className="focus-ring min-w-0 rounded-sm text-sm font-semibold [overflow-wrap:anywhere] hover:underline">
            {proposal.title}
          </Link>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {proposal.funding ? <Badge variant={FUNDING_BADGE[proposal.funding]}>{t(`funding.${proposal.funding}`)}</Badge> : null}
          {proposal.status !== "active" ? <Badge variant="outline">{t(`status.${proposal.status}`, { date: date(proposal.status === "upcoming" ? proposal.start : proposal.end) })}</Badge> : null}
          {voted ? <VotedBadge kind="proposals" /> : null}
          <span>{t.rich("by", { creator: proposal.creator.name, link: () => <UserLink user={proposal.creator} /> })}</span>
          {proposal.receiver.name !== proposal.creator.name ? (
            <span>{t.rich("to", { receiver: proposal.receiver.name, link: () => <UserLink user={proposal.receiver} /> })}</span>
          ) : null}
        </span>
        <GovernanceFacts
          facts={[
            { key: "daily", node: <RowAmount amount={proposal.dailyPay} message={(amount) => t("daily", { amount })} /> },
            { key: "period", node: t("period", { start: date(proposal.start), end: date(proposal.end) }) },
            { key: "total", node: <RowAmount amount={proposal.totalPay} message={(amount) => t("total", { amount })} /> },
            votes,
          ]}
        />
      </div>
      {button}
    </li>
  );
}

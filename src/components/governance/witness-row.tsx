"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { ExternalLink } from "@/components/ui/external-link";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserLink } from "@/components/user/user-link";
import { lastBlockAt, witnessVoteBlock, type Witness } from "@/domain/governance/governance";
import { formatAmountCompact, formatAmountWithSymbol } from "@/domain/wallet/wallet";

import { GovernanceFacts } from "./governance-facts";
import { useGovernanceViewer } from "./governance-viewer";
import { GovernanceVoteButton, VotedBadge } from "./governance-vote-button";
import { WitnessVotersButton } from "./witness-voters";

/**
 * A witness in the list: rank, avatar and name, its state (disabled, inactive, the viewer's vote),
 * Vote / Remove vote and Voters (who votes for it, with weight); then its facts: approval in HP, version, last block, missed blocks, price
 * feed, announcement. One layout at every width (rows, never a table), wrapping on phones.
 */
export function WitnessRow({ witness, asOf }: { witness: Witness; asOf: string }) {
  const t = useTranslations("Governance.witnesses");
  const locale = useLocale();
  const { state, voteWitness } = useGovernanceViewer();
  const name = witness.account.name;
  const governance = state.status === "ready" ? state.governance : null;
  const voted = governance?.witnessVotes.includes(name) ?? false;
  const blocked = governance ? witnessVoteBlock(governance, name) !== null : state.status !== "logged-out";
  const blockAt = lastBlockAt(asOf, witness.lastBlockAgeSeconds);

  const facts = [
    {
      key: "votes",
      node: <span title={formatAmountWithSymbol(witness.votesHp, locale)}>{t("votes", { amount: formatAmountCompact(witness.votesHp, locale) })}</span>,
    },
    witness.version ? { key: "version", node: t("version", { version: witness.version }) } : null,
    { key: "block", node: blockAt ? t.rich("lastBlock", { time: () => <RelativeTime date={blockAt} reference={asOf} /> }) : t("noBlock") },
    { key: "missed", node: t("missed", { count: witness.missedBlocks }) },
    { key: "feed", node: witness.feed ? t("feed", { price: formatAmountWithSymbol(witness.feed.price, locale) }) : t("noFeed") },
    witness.announcement
      ? {
          key: "announcement",
          node: witness.announcement.internal ? (
            <Link href={witness.announcement.href} className="focus-ring min-w-0 truncate rounded-sm text-foreground hover:underline">
              {t("announcement")}
            </Link>
          ) : (
            <ExternalLink href={witness.announcement.href}>{witness.announcement.label}</ExternalLink>
          ),
        }
      : null,
  ];

  return (
    <li className="flex min-w-0 items-start gap-3 py-3 first:pt-0 last:pb-0" data-slot="witness-row" data-status={witness.status}>
      <span className="w-8 shrink-0 pt-2 text-right text-xs font-semibold text-muted-foreground tabular-nums">
        {witness.rank === null ? null : t("rank", { rank: witness.rank })}
      </span>
      <UserAvatar user={witness.account} size="md" decorative />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <UserLink user={witness.account} variant="strong" />
          {witness.status !== "active" ? (
            <Badge variant="outline" title={t(`statusHelp.${witness.status}`)}>
              {t(`status.${witness.status}`)}
            </Badge>
          ) : null}
          {witness.rank === null ? <Badge>{t("unranked")}</Badge> : null}
          {voted ? <VotedBadge kind="witnesses" /> : null}
        </span>
        <GovernanceFacts facts={facts} />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <GovernanceVoteButton kind="witnesses" voted={voted} disabled={blocked} values={{ name }} onPress={() => voteWitness(name, !voted)} />
        <WitnessVotersButton witness={name} />
      </div>
    </li>
  );
}

"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { ReactionList, ReactionRow } from "@/components/content/reaction-list";
import { useReactionPages } from "@/components/content/use-reaction-pages";
import { Button } from "@/components/ui/button";
import { PopoverSheet } from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { readWitnessVoters } from "@/client-chain/governance-reads";
import { WITNESS_VOTER_SORTS, type WitnessVoter, type WitnessVoterSort } from "@/domain/governance/witness-voters";
import { formatAmountCompact, formatAmountWithSymbol } from "@/domain/wallet/wallet";

/**
 * Who votes for a witness, heaviest first (or newest), each with the weight that counts: own stake
 * plus stake proxied to them, in HP. Read by the reader's browser from the block explorer's API
 * only while open (never with the page), in pages ("Show more"). Over the shared `ReactionList`
 * in a `PopoverSheet`, as the post voters list.
 */
export function WitnessVotersButton({ witness }: { witness: string }) {
  const t = useTranslations("Governance.witnesses.voters");
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button ref={anchor} variant="ghost" size="sm" aria-haspopup="dialog" aria-expanded={open} aria-label={t("openLabel", { name: witness })} onClick={() => setOpen(true)}>
        {t("open")}
      </Button>
      <PopoverSheet open={open} onOpenChange={setOpen} anchor={anchor} title={t("title", { name: witness })} finalFocus={anchor}>
        <WitnessVotersPanel witness={witness} open={open} />
      </PopoverSheet>
    </>
  );
}

function WitnessVotersPanel({ witness, open }: { witness: string; open: boolean }) {
  const t = useTranslations("Governance.witnesses.voters");
  const locale = useLocale();
  const viewer = useSession()?.account ?? null;
  const pages = useReactionPages<WitnessVoter, WitnessVoterSort, { total: number }>(open, "weight", async (sort, cursor) => {
    const page = await readWitnessVoters(witness, sort, cursor);
    return { items: page.voters, next: page.next, asOf: page.asOf, extra: { total: page.total } };
  });
  return (
    <ReactionList
      header={
        <div className="flex flex-col gap-2">
          <Tabs value={pages.sort} onValueChange={(value) => pages.setSort(value === "newest" ? "newest" : "weight")}>
            <TabsList aria-label={t("sort")}>
              {WITNESS_VOTER_SORTS.map((sort) => (
                <TabsTrigger key={sort} value={sort} size="sm">
                  {t(`sorts.${sort}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {pages.extra ? <p className="text-xs text-muted-foreground">{t("total", { count: pages.extra.total })}</p> : null}
        </div>
      }
      status={pages.status}
      empty={pages.items.length === 0}
      hasMore={pages.hasMore}
      loadingMore={pages.loadingMore}
      onMore={pages.more}
      onRetry={pages.retry}
      listLabel={t("list")}
      emptyText={t("empty")}
      errorText={t("error")}
      scrollKey={pages.sort}
      footer={<p className="text-xs text-muted-foreground">{t("hint")}</p>}
    >
      {pages.items.map(({ voter, weightHp, proxiedHp, votedAt }) => (
        <ReactionRow key={voter.name} user={voter} mine={voter.name === viewer} date={votedAt} reference={pages.reference}>
          <span className="flex flex-col items-end text-right tabular-nums">
            <span className="text-sm font-semibold" title={formatAmountWithSymbol(weightHp, locale)}>
              {t("weight", { amount: formatAmountCompact(weightHp, locale) })}
            </span>
            {proxiedHp.units !== "0" ? <span className="text-xs text-muted-foreground">{t("proxied", { amount: formatAmountCompact(proxiedHp, locale) })}</span> : null}
          </span>
        </ReactionRow>
      ))}
    </ReactionList>
  );
}

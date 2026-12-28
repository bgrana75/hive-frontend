import { useLocale, useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { FundingFacts } from "@/domain/governance/governance";
import { formatAmountCompact, formatAmountWithSymbol } from "@/domain/wallet/wallet";

/**
 * Above the proposals: what the fund pays today (1% of its HBD) and the funding line (the return
 * proposal's votes). A part that could not be read says so; the list still shows.
 */
export function FundingCard({ facts }: { facts: FundingFacts }) {
  const t = useTranslations("Governance.proposals");
  const locale = useLocale();
  return (
    <Card as="section" flushOnPhone aria-label={t("budget")} data-slot="funding-card">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">{t("budget")}</dt>
          {facts.dailyBudget ? (
            <dd className="text-lg font-semibold tabular-nums" title={formatAmountWithSymbol(facts.dailyBudget, locale)}>
              {t("budgetValue", { amount: formatAmountCompact(facts.dailyBudget, locale) })}
            </dd>
          ) : (
            <dd className="text-sm text-muted-foreground">{t("budgetUnknown")}</dd>
          )}
          <dd className="text-xs text-muted-foreground">{t("budgetHelp")}</dd>
        </div>
        {facts.thresholdHp ? (
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{t("line")}</dt>
            <dd className="text-lg font-semibold tabular-nums" title={formatAmountWithSymbol(facts.thresholdHp, locale)}>
              {t("lineValue", { amount: formatAmountCompact(facts.thresholdHp, locale) })}
            </dd>
            <dd className="text-xs text-muted-foreground">{t("lineHelp")}</dd>
          </div>
        ) : null}
      </dl>
    </Card>
  );
}

/** The funding card while the fund is read. */
export function FundingCardSkeleton() {
  return (
    <Card flushOnPhone aria-hidden>
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((index) => (
          <div key={index} className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        ))}
      </div>
    </Card>
  );
}

import { useFormatter, useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";

/**
 * An author's Hive reputation in a small quiet pill after their name (the `xs` muted Badge, owner
 * 2026-12-28), in the reader's number format. The pill is inline and led by its text, so the number
 * sits on the line's baseline (META_LINE) and the 18px pill stays inside the 22px line. Not a link;
 * "Reputation 72" as its tooltip and for screen readers. Display only: the score comes from the DTO (`reputationScore`, user.ts) and is
 * left out by the caller when unknown, never a placeholder.
 */
export function ReputationScore({ score }: { score: number }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  const label = t("reputationLabel", { score });
  return (
    <Badge size="xs" title={label} data-slot="reputation">
      <span aria-hidden className="tabular-nums">
        {format.number(score)}
      </span>
      <span className="sr-only">{label}</span>
    </Badge>
  );
}

import { useFormatter, useTranslations } from "next-intl";

/**
 * An author's Hive reputation as a small muted number after their name ("@name 72", as other Hive
 * front-ends show it), in the reader's number format. Not a link; "Reputation 72" as its tooltip and
 * for screen readers. Display only: the score comes from the DTO (`reputationScore`, user.ts) and is
 * left out by the caller when unknown, never a placeholder.
 */
export function ReputationScore({ score }: { score: number }) {
  const t = useTranslations("Profile");
  const format = useFormatter();
  const label = t("reputationLabel", { score });
  return (
    <span title={label} className="text-xs text-muted-foreground tabular-nums" data-slot="reputation">
      <span aria-hidden>{format.number(score)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

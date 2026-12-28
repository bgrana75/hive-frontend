import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

/**
 * A row's facts on one wrapping line, small and muted, joined by the separator ("98.7M HP votes ·
 * v1.28.10 · …"): the witnesses' and the proposals' meta line. Null facts are left out. Each fact
 * carries its separator in front, and the line is shifted left by one separator's width inside a
 * clipping box, so a line that wraps never starts with "·".
 */
export function GovernanceFacts({ facts }: { facts: readonly ({ key: string; node: ReactNode } | null)[] }) {
  const separator = useTranslations("Governance")("separator");
  const shown = facts.filter((fact) => fact !== null);
  return (
    <div className="min-w-0 overflow-hidden">
      <p className="-ml-3.5 flex min-w-0 flex-wrap items-center gap-y-0.5 text-xs text-muted-foreground tabular-nums">
        {shown.map((fact) => (
          <span
            key={fact.key}
            data-separator={separator}
            className="flex min-w-0 items-center before:inline-block before:w-3.5 before:shrink-0 before:text-center before:content-[attr(data-separator)]"
          >
            <span className="min-w-0 truncate">{fact.node}</span>
          </span>
        ))}
      </p>
    </div>
  );
}

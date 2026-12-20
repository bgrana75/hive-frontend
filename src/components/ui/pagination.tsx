import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";

export type PaginationProps = {
  /** Link to the previous page; disabled when missing. */
  previousHref?: string;
  /** Link to the next page; disabled when missing. */
  nextHref?: string;
  /** Optional position text between the buttons, e.g. "Page 2". */
  status?: string;
};

/**
 * Previous / next links for paged lists that live in the URL (search results, profile tabs).
 * Hive lists are cursor-based, so there are no page numbers. Feeds use LoadMore instead.
 */
export function Pagination({ previousHref, nextHref, status }: PaginationProps) {
  const t = useTranslations("UI.pagination");
  return (
    <nav aria-label={t("label")} className="flex items-center justify-between gap-3">
      <PageLink href={previousHref} rel="prev">
        <ChevronLeftIcon />
        {t("previous")}
      </PageLink>
      {status ? <span className="text-sm text-muted-foreground">{status}</span> : null}
      <PageLink href={nextHref} rel="next">
        {t("next")}
        <ChevronRightIcon />
      </PageLink>
    </nav>
  );
}

function PageLink({ href, rel, children }: { href?: string; rel: "prev" | "next"; children: React.ReactNode }) {
  if (!href) {
    return (
      <Button variant="secondary" disabled>
        {children}
      </Button>
    );
  }
  return (
    <Button variant="secondary" nativeButton={false} render={<Link href={href} rel={rel} />}>
      {children}
    </Button>
  );
}

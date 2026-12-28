"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

import { usePagedList } from "@/components/list/use-paged-list";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { SearchBox } from "@/components/ui/search-box";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { normaliseAccountInput } from "@/domain/session/session";
import type { Witness, WitnessPage } from "@/domain/governance/governance";
import { loadMoreWitnesses, lookupWitness } from "@/domain/governance/governance.actions";

import { GovernanceRowsSkeleton } from "./governance-skeletons";
import { WitnessRow } from "./witness-row";

type Lookup = { name: string; status: "loading" } | { name: string; status: "found"; witness: Witness; asOf: string } | { name: string; status: "none" | "error" };

/**
 * The witnesses by votes: the top 100 from the server, the next hundreds through Load more (the
 * shared remembered pages), and a search that filters the rows shown by name. A name not among them
 * can be looked up on the chain (one keyed read), shown as a row outside the ranking.
 */
export function WitnessList({ initialPage, listKey = "governance:witnesses" }: { initialPage: WitnessPage; /** /dev/ui: a key of its own per demo. */ listKey?: string }) {
  const t = useTranslations("Governance.witnesses");
  const { pages, loading, done, loadMore } = usePagedList({
    listKey,
    initialPage,
    nextCursor: (page) => page.cursor,
    load: loadMoreWitnesses,
    errorMessage: t("loadError"),
  });
  const [query, setQuery] = useState("");
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [, startLookup] = useTransition();

  const rows = pages.flatMap((page) => page.witnesses.map((witness) => ({ witness, asOf: page.asOf })));
  const needle = normaliseAccountInput(query);
  const shown = needle ? rows.filter(({ witness }) => witness.account.name.includes(needle)) : rows;
  const canLookUp = needle !== "" && shown.length === 0 && isAccountName(needle);
  const current = lookup?.name === needle ? lookup : null;

  const find = () => {
    const name = needle;
    setLookup({ name, status: "loading" });
    startLookup(async () => {
      const result = await lookupWitness(name);
      if (!result.success) setLookup({ name, status: "error" });
      else if (result.data.witness) setLookup({ name, status: "found", witness: result.data.witness, asOf: result.data.asOf });
      else setLookup({ name, status: "none" });
    });
  };

  if (rows.length === 0) {
    return (
      <div className="px-3 sm:px-0">
        <EmptyState title={t("empty.title")} description={t("empty.description")} />
      </div>
    );
  }

  return (
    <Card as="section" flushOnPhone aria-labelledby="witness-list-title">
      <CardTitle id="witness-list-title">{t("listTitle")}</CardTitle>
      <SearchBox
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        label={t("searchLabel")}
        placeholder={t("searchPlaceholder")}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={17}
      />
      {shown.length > 0 ? (
        <ul aria-label={t("listTitle")} className="flex flex-col divide-y divide-border">
          {shown.map(({ witness, asOf }) => (
            <WitnessRow key={witness.account.name} witness={witness} asOf={asOf} />
          ))}
        </ul>
      ) : current?.status === "found" ? (
        <ul aria-label={t("listTitle")} className="flex flex-col">
          <WitnessRow witness={current.witness} asOf={current.asOf} />
        </ul>
      ) : (
        <div className="flex flex-col items-start gap-2 py-2 text-sm text-muted-foreground" role="status">
          <p>
            {current?.status === "none"
              ? t("notWitness", { name: needle })
              : current?.status === "error"
                ? t("lookupError")
                : t("noMatch", { query: query.trim() })}
          </p>
          {canLookUp && current?.status !== "none" ? (
            <Button size="sm" loading={current?.status === "loading"} onClick={find}>
              {t("lookup", { name: needle })}
            </Button>
          ) : null}
        </div>
      )}
      {needle ? null : <LoadMore onLoadMore={loadMore} loading={loading} done={done} />}
    </Card>
  );
}

/** The witnesses while the first page loads. */
export function WitnessListSkeleton() {
  const t = useTranslations("Governance.witnesses");
  return <GovernanceRowsSkeleton label={t("loading")} />;
}

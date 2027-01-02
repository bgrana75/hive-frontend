"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

import { usePagedList } from "@/components/list/use-paged-list";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { LoadMore } from "@/components/ui/load-more";
import { SearchBox } from "@/components/ui/search-box";
import { Spinner } from "@/components/ui/spinner";
import { StatusNote } from "@/components/ui/status-note";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { normaliseAccountInput } from "@/domain/session/session";
import {
  missingVotedWitnesses,
  votedWitnessRows,
  WITNESS_FILTERS,
  witnessRowsOf,
  type Witness,
  type WitnessFilter,
  type WitnessPage,
} from "@/domain/governance/governance";
import { loadMoreWitnesses, loadVotedWitnesses, lookupWitness } from "@/domain/governance/governance.actions";

import { useGovernanceViewer } from "./governance-viewer";
import { GovernanceRowsSkeleton } from "./governance-skeletons";
import { WitnessRow } from "./witness-row";

/** The voted witnesses the loaded pages lack, read once per name: the pages found, the names asked, the read's state. */
type VotedExtra = { pages: WitnessPage[]; asked: ReadonlySet<string>; status: "idle" | "loading" | "error" };
const NO_EXTRA: VotedExtra = { pages: [], asked: new Set(), status: "idle" };

type Lookup = { name: string; status: "loading" } | { name: string; status: "found"; witness: Witness; asOf: string } | { name: string; status: "none" | "error" };

/**
 * The witnesses by votes: the top 100 from the server, the next hundreds through Load more (the
 * shared remembered pages), and a search that filters the rows shown by name. A name not among them
 * can be looked up on the chain (one keyed read), shown as a row outside the ranking.
 *
 * A logged-in viewer whose votes are read also gets All / Your votes (in-page Tabs). Your votes shows
 * every witness in the viewer's own votes (the same state the vote buttons read) with its rank:
 * those the loaded pages lack are read once through `loadVotedWitnesses`. A vote removed here
 * takes the row away at once (the optimistic state); under a proxy the list is empty and says why.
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
  const { state } = useGovernanceViewer();
  const governance = state.status === "ready" ? state.governance : null;
  const [chosenFilter, setFilter] = useState<WitnessFilter>("all");
  const [extra, setExtra] = useState<VotedExtra>(NO_EXTRA);
  const [, startVoted] = useTransition();
  // Only a viewer whose votes are known can filter by them; anyone else sees every witness.
  const filter: WitnessFilter = governance ? chosenFilter : "all";

  const rows = witnessRowsOf(pages);
  const listed = filter === "voted" && governance ? votedWitnessRows([...rows, ...witnessRowsOf(extra.pages)], governance.witnessVotes) : rows;
  const needle = normaliseAccountInput(query);
  const shown = needle ? listed.filter(({ witness }) => witness.account.name.includes(needle)) : listed;
  const canLookUp = filter === "all" && needle !== "" && shown.length === 0 && isAccountName(needle);

  /** Reads the voted witnesses neither the pages nor an earlier read have (once per name). */
  const readVoted = (votes: readonly string[], retry = false) => {
    const missing = missingVotedWitnesses([...rows, ...witnessRowsOf(extra.pages)], votes).filter((name) => retry || !extra.asked.has(name));
    if (missing.length === 0) return;
    setExtra((current) => ({ ...current, status: "loading" }));
    startVoted(async () => {
      const result = await loadVotedWitnesses(missing);
      setExtra((current) =>
        result.success && result.data
          ? { pages: [...current.pages, ...result.data], asked: new Set([...current.asked, ...missing]), status: "idle" }
          : { ...current, status: "error" },
      );
    });
  };

  const choose = (next: WitnessFilter) => {
    setFilter(next);
    if (next === "voted" && governance) readVoted(governance.witnessVotes);
  };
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
      {governance ? (
        <Tabs value={filter} onValueChange={(value) => choose(value === "voted" ? "voted" : "all")}>
          <TabsList aria-label={t("filter.label")}>
            {WITNESS_FILTERS.map((value) => (
              <TabsTrigger key={value} value={value} size="sm">
                {t(`filter.${value}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}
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
      {filter === "voted" && governance && governance.witnessVotes.length === 0 ? (
        <EmptyState
          title={governance.proxy ? t("votedEmpty.proxyTitle") : t("votedEmpty.title")}
          description={governance.proxy ? t("votedEmpty.proxyDescription", { proxy: governance.proxy }) : t("votedEmpty.description")}
        />
      ) : shown.length > 0 ? (
        <ul aria-label={t("listTitle")} className="flex flex-col divide-y divide-border">
          {shown.map(({ witness, asOf }) => (
            <WitnessRow key={witness.account.name} witness={witness} asOf={asOf} />
          ))}
        </ul>
      ) : filter === "voted" && extra.status === "loading" ? null : current?.status === "found" ? (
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
      {filter === "voted" && governance && extra.status === "loading" ? (
        <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
          <Spinner />
          <span>{t("votedLoading")}</span>
        </div>
      ) : null}
      {filter === "voted" && governance && extra.status === "error" ? (
        <div className="flex flex-col items-start gap-2">
          <StatusNote>{t("votedError")}</StatusNote>
          <Button size="sm" onClick={() => readVoted(governance.witnessVotes, true)}>
            {t("retry")}
          </Button>
        </div>
      ) : null}
      {needle || filter === "voted" ? null : <LoadMore onLoadMore={loadMore} loading={loading} done={done} />}
    </Card>
  );
}

/** The witnesses while the first page loads. */
export function WitnessListSkeleton() {
  const t = useTranslations("Governance.witnesses");
  return <GovernanceRowsSkeleton label={t("loading")} />;
}

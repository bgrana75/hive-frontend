"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { FreshPill } from "@/components/list/fresh-pill";
import { useArrivals } from "@/components/list/use-arrivals";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { LoadMore } from "@/components/ui/load-more";

const FAKE_LOAD_MS = 600;
const BATCH = 3;

/**
 * The "New posts" pill on a sample list: press it and the sample's first page is replaced, the cards
 * arriving softly (the same useArrivals as the real feeds); Load more adds a batch that arrives the
 * same way. Sample data only: nothing is fetched.
 */
export function FreshListDemo() {
  const t = useTranslations("DevUi.interactions");
  const listRef = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const [items, setItems] = useState(() => Array.from({ length: BATCH }, (_, index) => `0-${index}`));
  const [fresh, setFresh] = useState(true);
  const [loading, setLoading] = useState(false);
  useArrivals(listRef, items, false);

  const showFresh = () => {
    setLoading(true);
    window.setTimeout(() => {
      const next = round + 1;
      setRound(next);
      setItems(Array.from({ length: BATCH }, (_, index) => `${next}-${index}`));
      setFresh(false);
      setLoading(false);
    }, FAKE_LOAD_MS);
  };
  const loadMore = () => setItems((shown) => [...shown, ...Array.from({ length: BATCH }, (_, index) => `${round}-${shown.length + index}`)]);

  return (
    <div className="flex flex-col gap-3" data-demo="fresh-list">
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" onClick={() => setFresh(true)}>
          {t("newArrive")}
        </Button>
      </div>
      <div ref={listRef} className="relative min-h-40 pt-12">
        <FreshPill fresh={fresh ? { count: 3, more: false } : null} kind="posts" loading={loading} onPress={showFresh} />
        <div className="flex flex-col gap-2">
          {items.map((key) => (
            <div key={key} data-arrival={key}>
              <Card>
                <CardTitle as="h3">{t("sampleCard", { key })}</CardTitle>
                <CardDescription>{t("sampleCardText")}</CardDescription>
              </Card>
            </div>
          ))}
        </div>
      </div>
      <LoadMore onLoadMore={loadMore} auto={false} />
    </div>
  );
}

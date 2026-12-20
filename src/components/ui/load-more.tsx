import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

export type LoadMoreProps = {
  onLoadMore?: () => void;
  /** True while the next page is being fetched. */
  loading?: boolean;
  /** True when there is nothing more to load: shows the end-of-list note instead. */
  done?: boolean;
};

/** The end of an infinite feed: a "Load more" button, or a note once everything is shown. */
export function LoadMore({ onLoadMore, loading = false, done = false }: LoadMoreProps) {
  const t = useTranslations("UI.loadMore");
  return (
    <div className="flex justify-center py-2" aria-live="polite">
      {done ? (
        <p className="text-sm text-muted-foreground">{t("done")}</p>
      ) : (
        <Button variant="secondary" loading={loading} onClick={onLoadMore}>
          {loading ? t("loading") : t("label")}
        </Button>
      )}
    </div>
  );
}

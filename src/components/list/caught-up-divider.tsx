import { useTranslations } from "next-intl";

/**
 * The one line inside a list where its new items end and items the reader has already seen begin
 * ("You're caught up"): a hairline on each side of a short note. For you puts it above the first
 * post shown lately (docs/RECOMMENDER.md "Fresh on reload"). A separator, not a heading: the list
 * goes on under it.
 */
export function CaughtUpDivider() {
  const t = useTranslations("UI.caughtUp");
  return (
    <div role="separator" aria-label={t("title")} data-slot="caught-up-divider" className="flex items-center gap-3 px-3 py-2 sm:px-0">
      <span aria-hidden className="h-px flex-1 bg-border" />
      <span aria-hidden className="flex flex-col items-center text-center">
        <span className="text-sm font-semibold text-foreground">{t("title")}</span>
        <span className="text-xs text-muted-foreground">{t("description")}</span>
      </span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}

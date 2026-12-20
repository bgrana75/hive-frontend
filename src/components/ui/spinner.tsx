import { useTranslations } from "next-intl";

import { SpinnerIcon } from "@/components/ui/icons";

/** An indeterminate progress indicator with an accessible "Loading" name. */
export function Spinner() {
  const t = useTranslations("UI");
  return (
    <span role="status" className="inline-flex text-muted-foreground">
      <SpinnerIcon aria-hidden className="size-5 animate-spin" />
      <span className="sr-only">{t("loading")}</span>
    </span>
  );
}

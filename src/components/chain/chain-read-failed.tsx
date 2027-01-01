"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";

/** What a browser view shows when no public Hive API node answered: the shared error state with "Try again". */
export function ChainReadFailed({ retry }: { retry: () => void }) {
  const t = useTranslations("ChainRead");
  const ui = useTranslations("UI.error");
  return (
    <ErrorState
      title={t("failed.title")}
      description={t("failed.description")}
      action={
        <Button variant="secondary" onClick={retry}>
          {ui("retry")}
        </Button>
      }
    />
  );
}

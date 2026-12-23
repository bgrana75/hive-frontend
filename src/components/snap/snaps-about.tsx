import { useTranslations } from "next-intl";

import { Card, CardDescription, CardTitle } from "@/components/ui/card";

/** The Snaps sidebar box (snaps mock-up): one timeline from every microblog app, and what the badge means. */
export function SnapsAbout() {
  const t = useTranslations("Snaps.about");
  return (
    <Card as="section" aria-labelledby="snaps-about">
      <CardTitle id="snaps-about">{t("title")}</CardTitle>
      <CardDescription>{t("text")}</CardDescription>
    </Card>
  );
}

import { useTranslations } from "next-intl";

import { Card, CardDescription, CardTitle } from "@/components/ui/card";

/** The Videos section's sidebar box: what the section shows and how it is ordered (never by payout). */
export function VideosAbout() {
  const t = useTranslations("Videos.about");
  return (
    <Card as="section" aria-labelledby="videos-about">
      <CardTitle id="videos-about">{t("title")}</CardTitle>
      <CardDescription>{t("text")}</CardDescription>
    </Card>
  );
}

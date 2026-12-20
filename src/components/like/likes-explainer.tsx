import { useTranslations } from "next-intl";

import { Card, CardDescription, CardTitle } from "@/components/ui/card";

/** The short "Likes and votes" sidebar card from the mock-up: heart vs Hive vote vs tip. */
export function LikesExplainer() {
  const t = useTranslations("Sidebar");
  return (
    <Card as="section" aria-labelledby="likes-explainer">
      <CardTitle id="likes-explainer">{t("likesTitle")}</CardTitle>
      <CardDescription>{t("likesText")}</CardDescription>
    </Card>
  );
}

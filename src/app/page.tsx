import { useTranslations } from "next-intl";

import { SITE } from "@/config/site";

export default function HomePage() {
  const t = useTranslations("HomePage");

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-2 p-8">
      <h1 className="text-3xl font-semibold">
        {t("heading", { siteName: SITE.name })}
      </h1>
      <p className="text-muted-foreground">{t("status")}</p>
    </main>
  );
}

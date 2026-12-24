"use client";

import { useTranslations } from "next-intl";

import { Card, CardTitle } from "@/components/ui/card";

import { LanguageSelect } from "./language-select";

/**
 * /settings "Language": the switcher, saved with the account so every device follows it. The card
 * title names the select, so the word is shown once.
 */
export function LanguageSettings() {
  const t = useTranslations("Language");
  return (
    <Card as="section" aria-labelledby="settings-language" data-slot="language-settings">
      <CardTitle>
        <span id="settings-language">{t("title")}</span>
      </CardTitle>
      <LanguageSelect hint={t("hint")} labelledBy="settings-language" />
    </Card>
  );
}

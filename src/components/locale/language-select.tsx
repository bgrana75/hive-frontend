"use client";

import { useTranslations } from "next-intl";

import { SelectField } from "@/components/form/select-field";
import { toast } from "@/components/ui/toast";
import { AUTO_LOCALE, isLocale, LOCALES } from "@/i18n/locales";

import { useSwitchLocale, type SwitchLocaleActions } from "./use-switch-locale";

/**
 * The language switcher: the shared Select with "Automatic" first (the browser's language decides;
 * it names the language that gives now) and then every language by its own name ("English",
 * "Português (Brasil)"). Used in Settings → Language, at the foot of the left navigation and on the
 * login page, so it is reachable logged out on every screen size. `labelledBy`: a visible heading
 * that names it instead of its own label (the settings card). `actions` for tests.
 */
export function LanguageSelect({ hint, labelledBy, actions }: { hint?: string; labelledBy?: string; actions?: SwitchLocaleActions }) {
  const t = useTranslations("Language");
  const { choice, automatic, switchTo, saving } = useSwitchLocale(actions);
  const options = [
    { value: AUTO_LOCALE, label: t("automatic", { language: t(`names.${automatic}`) }) },
    ...LOCALES.map((locale) => ({ value: locale, label: t(`names.${locale}`) })),
  ];
  return (
    <SelectField
      label={t("label")}
      labelledBy={labelledBy}
      hint={hint}
      options={options}
      value={choice}
      disabled={saving}
      onValueChange={(value) => {
        if (value !== AUTO_LOCALE && !isLocale(value)) return;
        void switchTo(value).then((switched) => (switched ? undefined : toast.error(t("saveFailed"), { id: "language" })));
      }}
    />
  );
}

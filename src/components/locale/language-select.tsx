"use client";

import { useTranslations } from "next-intl";

import { SelectField } from "@/components/form/select-field";
import { toast } from "@/components/ui/toast";
import { isLocale, LOCALES } from "@/i18n/locales";

import { useSwitchLocale, type SwitchLocaleActions } from "./use-switch-locale";

/**
 * The language switcher: the shared Select with every language by its own name ("English",
 * "Português (Brasil)"). Used in Settings → Language, at the foot of the left navigation and on
 * the login page, so it is reachable logged out on every screen size. `actions` for tests.
 */
export function LanguageSelect({ hint, actions }: { hint?: string; actions?: SwitchLocaleActions }) {
  const t = useTranslations("Language");
  const { current, switchTo, saving } = useSwitchLocale(actions);
  return (
    <SelectField
      label={t("label")}
      hint={hint}
      options={LOCALES.map((locale) => ({ value: locale, label: t(`names.${locale}`) }))}
      value={current}
      disabled={saving}
      onValueChange={(value) => {
        if (!isLocale(value)) return;
        void switchTo(value).then((switched) => (switched ? undefined : toast.error(t("saveFailed"), { id: "language" })));
      }}
    />
  );
}

"use client";

import { useTranslations } from "next-intl";

import { LightIcon, NightIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { isTheme, THEMES, type Theme } from "./theme";
import { useTheme } from "./use-theme";

const ICON: Record<Theme, typeof NightIcon> = { night: NightIcon, light: LightIcon };

/** Night / Light pill switch. Applies at once and is remembered on this device. */
export function ThemeSwitcher() {
  const t = useTranslations("Theme");
  const { theme, setTheme } = useTheme();
  return (
    <Tabs
      value={theme}
      // Only a user's pick is remembered; Base UI's automatic fallbacks ("initial", "missing") are not.
      onValueChange={(value, details) => {
        if (details.reason === "none" && isTheme(value)) setTheme(value);
      }}
    >
      <TabsList aria-label={t("label")}>
        {THEMES.map((name) => {
          const Icon = ICON[name];
          return (
            <TabsTrigger key={name} value={name}>
              <Icon aria-hidden />
              {t(name)}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

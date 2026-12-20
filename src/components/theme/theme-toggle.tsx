"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { LightIcon, NightIcon } from "@/components/ui/icons";

import { useTheme } from "./use-theme";

/**
 * One-tap Night / Light switch for the top bar, remembered on this device. Shows the theme it
 * switches to. (ThemeSwitcher is the labelled pill version, for settings and /dev/ui.)
 */
export function ThemeToggle() {
  const t = useTranslations("Theme");
  const { theme, setTheme } = useTheme();
  // `theme` is null while hydrating; Night is the default, so the first label offers Light.
  const toLight = theme !== "light";
  return (
    <Button
      variant="ghost"
      size="icon"
      label={toLight ? t("switchToLight") : t("switchToNight")}
      onClick={() => setTheme(toLight ? "light" : "night")}
    >
      {toLight ? <LightIcon /> : <NightIcon />}
    </Button>
  );
}

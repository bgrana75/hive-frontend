"use client";

import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";
import { Toaster as Sonner, toast } from "sonner";

import { useTheme } from "@/components/theme/use-theme";
import { ErrorIcon, InfoIcon, SpinnerIcon, SuccessIcon, WarningIcon } from "@/components/ui/icons";

/** Sonner reads its colours from these variables; we point them at the theme tokens. */
const TOKENS = {
  "--normal-bg": "var(--popover)",
  "--normal-text": "var(--popover-foreground)",
  "--normal-border": "var(--border)",
  "--border-radius": "var(--radius-xl)",
  fontFamily: "var(--font-sans)",
} as CSSProperties;

/**
 * Where toasts appear. Mounted once in the root layout. Show one from client code with
 * `toast(message)`, `toast.success(message)` or `toast.error(message)` from this module.
 */
export function Toaster() {
  const t = useTranslations("UI.toast");
  const { theme } = useTheme();
  return (
    <Sonner
      theme={theme === "light" ? "light" : "dark"}
      position="bottom-center"
      containerAriaLabel={t("region")}
      style={TOKENS}
      icons={{
        success: <SuccessIcon aria-hidden className="size-4" />,
        info: <InfoIcon aria-hidden className="size-4" />,
        warning: <WarningIcon aria-hidden className="size-4" />,
        error: <ErrorIcon aria-hidden className="size-4 text-destructive" />,
        loading: <SpinnerIcon aria-hidden className="size-4 animate-spin" />,
      }}
      toastOptions={{ closeButtonAriaLabel: t("close"), classNames: { toast: "shadow-none! text-sm!" } }}
    />
  );
}

export { toast };

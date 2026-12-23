"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AddToHomeScreenIcon, CloseIcon, InstallIcon, ShareIcon } from "@/components/ui/icons";
import { SITE } from "@/config/site";

import type { InstallOffer } from "./install-state";
import { dismissInstallBanner, promptInstall, useInstallState } from "./install-store";

/**
 * "Install HiveBR" (docs/PWA.md §4): a quiet entry in Settings and a one-time banner above the phone
 * tab bar after some engagement. Where the browser has an install prompt, Install opens it; on
 * iPhone and iPad it shows the Share → Add to Home Screen steps. Nothing shows in the installed app.
 * The rules are `install-state.ts`; the browser facts `install-store.ts`.
 */

/** The iOS steps: Share, Add to Home Screen, Add. */
export function IosInstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("Pwa.ios");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent placement="adaptive">
        <DialogHeader>
          <DialogTitle>{t("title", { siteName: SITE.name })}</DialogTitle>
          <DialogDescription>{t("body")}</DialogDescription>
        </DialogHeader>
        <ol className="flex flex-col gap-3 text-sm" data-slot="ios-install-steps">
          <li className="flex items-center gap-3">
            <ShareIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            {t("share")}
          </li>
          <li className="flex items-center gap-3">
            <AddToHomeScreenIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            {t("addToHomeScreen")}
          </li>
          <li className="flex items-center gap-3">
            <InstallIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            {t("confirm")}
          </li>
        </ol>
        <DialogFooter>
          <DialogClose render={<Button variant="primary">{t("done")}</Button>} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Install button for an offer: the browser's prompt, or the iOS steps. */
function InstallButton({ offer, size = "md", onInstall }: { offer: Exclude<InstallOffer, "none">; size?: "md" | "sm"; onInstall?: () => void }) {
  const t = useTranslations("Pwa.install");
  const [steps, setSteps] = useState(false);
  return (
    <>
      <Button
        variant="primary"
        size={size}
        onClick={() => {
          if (onInstall) onInstall();
          else if (offer === "prompt") void promptInstall();
          else setSteps(true);
        }}
      >
        <InstallIcon aria-hidden />
        {t(offer === "ios" ? "how" : "action")}
      </Button>
      <IosInstallDialog open={steps} onOpenChange={setSteps} />
    </>
  );
}

/** The banner's look, for the live banner and /dev/ui. */
export function InstallBannerView({ offer, onDismiss, onInstall }: { offer: Exclude<InstallOffer, "none">; onDismiss: () => void; onInstall?: () => void }) {
  const t = useTranslations("Pwa.install");
  return (
    <aside
      aria-label={t("title", { siteName: SITE.name })}
      data-slot="install-banner"
      className="flex items-center gap-3 border-t border-border bg-card py-2 ps-3 pe-1.5"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold">{t("title", { siteName: SITE.name })}</span>
        <span className="text-xs text-muted-foreground">{t("body")}</span>
      </div>
      <InstallButton offer={offer} size="sm" onInstall={onInstall} />
      <Button variant="ghost" size="icon-sm" label={t("dismiss")} onClick={onDismiss}>
        <CloseIcon />
      </Button>
    </aside>
  );
}

/** The phone banner, shown once after the third visit until installed or dismissed. Mounted above the tab bar (AppShell). */
export function InstallBanner() {
  const { offer, banner } = useInstallState();
  if (!banner || offer === "none") return null;
  return <InstallBannerView offer={offer} onDismiss={dismissInstallBanner} />;
}

/** The Settings card's look, for the live card and /dev/ui. */
export function InstallSettingsView({ offer, onInstall }: { offer: Exclude<InstallOffer, "none">; onInstall?: () => void }) {
  const t = useTranslations("Pwa.settings");
  return (
    <Card as="section" aria-labelledby="settings-install" data-slot="install-settings">
      <CardTitle>
        <span id="settings-install">{t("title")}</span>
      </CardTitle>
      <CardDescription>{t(offer === "ios" ? "bodyIos" : "body", { siteName: SITE.name })}</CardDescription>
      <div className="flex">
        <InstallButton offer={offer} onInstall={onInstall} />
      </div>
    </Card>
  );
}

/** /settings "App": install, where this browser can; nothing in the installed app or where it cannot. */
export function InstallAppSettings() {
  const { offer } = useInstallState();
  return offer === "none" ? null : <InstallSettingsView offer={offer} />;
}

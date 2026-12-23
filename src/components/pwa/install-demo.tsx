"use client";

import { useState } from "react";

import { toast } from "@/components/ui/toast";

import { InstallBannerView, InstallSettingsView } from "./install-app";
import type { InstallOffer } from "./install-state";

/** /dev/ui: the install banner and Settings card for an offer. "prompt" only announces itself; "ios" opens the real steps. */
export function InstallDemo({ offer, view, installedText }: { offer: Exclude<InstallOffer, "none">; view: "banner" | "settings"; installedText: string }) {
  const [dismissed, setDismissed] = useState(false);
  const onInstall = offer === "prompt" ? () => toast(installedText) : undefined;
  if (view === "settings") return <InstallSettingsView offer={offer} onInstall={onInstall} />;
  return dismissed ? null : <InstallBannerView offer={offer} onInstall={onInstall} onDismiss={() => setDismissed(true)} />;
}

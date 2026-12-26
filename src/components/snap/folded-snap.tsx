"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { FoldRow } from "@/components/content/fold-row";
import type { SnapSummary } from "@/domain/snap/snap";

import { SnapCard } from "./snap-card";

/**
 * A timeline snap by an account the viewer mutes (their own mutes or a followed mute list): the one
 * quiet fold row in its place, and the card once shown. The timeline is a shared public cache, so
 * this is decided in the browser (`useMutedAuthors`).
 */
export function FoldedSnap({ snap, reference }: { snap: SnapSummary; reference: string }) {
  const t = useTranslations("Snaps");
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-1.5 px-3 pt-2 sm:px-4" data-slot="folded-snap">
      <FoldRow label={t(shown ? "mutedShown" : "mutedHidden")} expanded={shown} onToggle={() => setShown(!shown)} />
      {shown ? <SnapCard snap={snap} reference={reference} /> : null}
    </div>
  );
}

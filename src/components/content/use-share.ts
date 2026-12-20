"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { toast } from "@/components/ui/toast";

/**
 * Sharing a post, snap or comment: the system share sheet where there is one (phones), else the
 * link is copied with a toast. `path` is a site path from the route builders.
 */
export function useShare(): (share: { path: string; title?: string }) => void {
  const t = useTranslations("Share");
  return useCallback(
    ({ path, title }) => {
      const url = new URL(path, window.location.origin).href;
      if (typeof navigator.share === "function") {
        navigator.share({ url, title }).catch(() => {
          // Closing the share sheet rejects too; nothing to tell the user.
        });
        return;
      }
      navigator.clipboard.writeText(url).then(
        () => toast.success(t("copied")),
        () => toast.error(t("failed")),
      );
    },
    [t],
  );
}

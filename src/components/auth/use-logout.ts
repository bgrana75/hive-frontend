"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { walletLogout } from "@/chain";
import { listMemory } from "@/components/list/history-entry";
import { toast } from "@/components/ui/toast";
import { logout, logoutEverywhere } from "@/domain/session/session.actions";

import { useSetSession } from "./session-provider";

/**
 * Logging out, the one way: end the server session (this browser, or every device), disconnect
 * the wallet in this browser, forget the session and the remembered lists on the page and refresh the server-rendered parts.
 */
export function useLogout(): (scope?: "this-device" | "everywhere") => Promise<void> {
  const t = useTranslations("Account");
  const router = useRouter();
  const setSession = useSetSession();
  return useCallback(
    async (scope: "this-device" | "everywhere" = "this-device") => {
      const result = scope === "everywhere" ? await logoutEverywhere() : await logout();
      if (!result.success) {
        toast.error(t("logoutFailed"));
        return;
      }
      await walletLogout();
      // Lists remembered for going back (Following, Saved, notifications…) belong to the account.
      listMemory().clear();
      setSession(null);
      router.refresh();
      toast(t(scope === "everywhere" ? "loggedOutEverywhere" : "loggedOut"), { id: "logout" });
    },
    [router, setSession, t],
  );
}

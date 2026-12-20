"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { toast } from "@/components/ui/toast";

/** Actions that need a logged-in Hive account. */
export type LoginAction = "like" | "vote" | "tip" | "save" | "reply" | "follow" | "join";

/**
 * The one response to an action that needs login, while login does not exist yet: a toast
 * ("Log in to like posts. Login is coming soon."). Returns a handler factory, so a button passes
 * `requireLogin("like")` as its onClick. When login ships, this hook opens the login dialog
 * instead and every button follows.
 */
export function useRequireLogin(): (action: LoginAction) => () => void {
  const t = useTranslations("Auth");
  return useCallback(
    (action: LoginAction) => () => {
      toast(t("loginRequired", { action: t(`actions.${action}`) }), { id: "login-required" });
    },
    [t],
  );
}

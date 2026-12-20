"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { toast } from "@/components/ui/toast";
import type { Session } from "@/domain/session/session";

import type { LoginAction } from "./login-actions";
import { useLoginDialog } from "./login-dialog";
import { useSession } from "./session-provider";

export type { LoginAction } from "./login-actions";

/**
 * The one response to an action that needs login. Returns a handler factory, so a button passes
 * `requireLogin("vote")` as its onClick:
 * - logged out: the login dialog opens ("Log in to vote"); after login the user stays where they are;
 * - logged in: `run(session)` when given; otherwise the action is not built yet and the shared
 *   "coming soon" message shows.
 */
export function useRequireLogin(): (action: LoginAction, run?: (session: Session) => void) => () => void {
  const t = useTranslations("Auth");
  const session = useSession();
  const openLogin = useLoginDialog();
  return useCallback(
    (action: LoginAction, run?: (session: Session) => void) => () => {
      if (!session) {
        openLogin({ action, onSuccess: run });
        return;
      }
      if (run) run(session);
      else toast(t("comingSoon", { action: t(`actionNames.${action}`) }), { id: "coming-soon" });
    },
    [session, openLogin, t],
  );
}

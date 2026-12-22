"use client";

import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Session } from "@/domain/session/session";

import { GoogleSteps } from "./google-steps";
import { currentPath, LoginPanel } from "./login-panel";
import type { LoginAction } from "./login-actions";
import { useViewer } from "./session-provider";

/**
 * The one login dialog, opened by "Log in" and by every action that needs login. It logs in where
 * the user is (no page change) and then runs `onSuccess`, so the user carries on with what they
 * were doing (the like they tapped is sent). After a Google sign-in without a linked Hive account
 * it shows the Google steps instead (link the account, optionally grant authority).
 */
export interface OpenLoginOptions {
  /** What the user was trying to do; the dialog says "Log in to like posts". */
  action?: LoginAction;
  onSuccess?: (session: Session) => void;
}

const LoginDialogContext = createContext<(options?: OpenLoginOptions) => void>(() => {});

export function LoginDialogProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("Login");
  const a = useTranslations("Auth");
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<LoginAction | undefined>(undefined);
  const viewer = useViewer();
  // Opened for a Google sign-in without a link: the Google steps stay until the dialog closes
  // (step 3 follows the link).
  const [steps, setSteps] = useState(false);
  const viewerRef = useRef(viewer);
  useEffect(() => {
    viewerRef.current = viewer;
  }, [viewer]);
  const onSuccess = useRef<OpenLoginOptions["onSuccess"]>(undefined);

  const openLogin = useCallback((options: OpenLoginOptions = {}) => {
    const current = viewerRef.current;
    setSteps(Boolean(current?.google && !current.session));
    setAction(options.action);
    onSuccess.current = options.onSuccess;
    setOpen(true);
  }, []);

  const handleSuccess = useCallback((session: Session) => {
    setOpen(false);
    const next = onSuccess.current;
    onSuccess.current = undefined;
    next?.(session);
  }, []);

  const value = useMemo(() => openLogin, [openLogin]);
  return (
    <LoginDialogContext value={value}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{steps ? t("finish.title") : t("title")}</DialogTitle>
            <DialogDescription>
              {steps ? t("finish.description") : action ? a("loginTo", { action: a(`actions.${action}`) }) : t("description")}
            </DialogDescription>
          </DialogHeader>
          {open && steps && viewer?.google ? (
            <GoogleSteps
              google={viewer.google}
              session={viewer.session}
              onDone={() => (viewer.session ? handleSuccess(viewer.session) : setOpen(false))}
            />
          ) : open ? (
            <LoginPanel onSuccess={handleSuccess} next={currentPath()} />
          ) : null}
        </DialogContent>
      </Dialog>
    </LoginDialogContext>
  );
}

/** Opens the login dialog. */
export function useLoginDialog(): (options?: OpenLoginOptions) => void {
  return useContext(LoginDialogContext);
}

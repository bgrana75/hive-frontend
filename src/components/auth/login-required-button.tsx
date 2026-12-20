"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { useRequireLogin, type LoginAction } from "./use-require-login";

export type LoginRequiredButtonProps = {
  /** What the button will do once login exists (Join, Follow, Add a comment). */
  action: LoginAction;
  variant?: "primary" | "secondary";
  size?: "md" | "sm";
  children: ReactNode;
};

/**
 * A text button for an action that needs login, for server-rendered places (sidebar boxes, the
 * comment section): it shows the shared "log in" toast until login ships, then follows the hook.
 */
export function LoginRequiredButton({ action, variant = "secondary", size = "md", children }: LoginRequiredButtonProps) {
  const requireLogin = useRequireLogin();
  return (
    <Button variant={variant} size={size} onClick={requireLogin(action)}>
      {children}
    </Button>
  );
}

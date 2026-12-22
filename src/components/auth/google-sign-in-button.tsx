"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { GoogleLogoIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * "Continue with Google" (docs/AUTH.md §9): a full page navigation to the sign-in Route Handler,
 * which sends the browser to Google and back to `next`. Google's branding: the standard "G" mark,
 * unaltered, and Google's own wording ("Continue with Google"; "Confirm with Google" for the
 * re-authentication before linking, unlinking or granting). The button itself is the shared
 * secondary Button, so it matches the wallet buttons next to it. Without `next` it comes back to the
 * page it is on (read after hydration, so the server and the first client render agree).
 */
export function GoogleSignInButton({ next, intent = "sign-in" }: { next?: string; intent?: "sign-in" | "confirm" }) {
  const t = useTranslations("Login.google");
  const here = useSyncExternalStore(noSubscription, currentPath, () => undefined);
  return (
    <Button variant="secondary" nativeButton={false} render={<a href={routes.googleSignIn(next ?? here)} />} data-slot="google-button">
      <GoogleLogoIcon />
      {intent === "confirm" ? t("confirm") : t("continue")}
    </Button>
  );
}

const noSubscription = () => () => {};
const currentPath = () => `${window.location.pathname}${window.location.search}`;

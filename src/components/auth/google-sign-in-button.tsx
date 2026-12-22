"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { GoogleLogoIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";

/**
 * "Continue with Google" (docs/AUTH.md §9): a full page navigation to the sign-in Route Handler,
 * which sends the browser to Google and back to `next`. Google's branding: the standard "G" mark,
 * unaltered, and Google's own wording ("Continue with Google"; "Confirm with Google" for the
 * re-authentication before linking, unlinking or granting). The button itself is the shared
 * secondary Button, so it matches the wallet buttons next to it.
 */
export function GoogleSignInButton({ next, intent = "sign-in" }: { next?: string; intent?: "sign-in" | "confirm" }) {
  const t = useTranslations("Login.google");
  return (
    <Button variant="secondary" nativeButton={false} render={<a href={routes.googleSignIn(next)} />} data-slot="google-button">
      <GoogleLogoIcon />
      {intent === "confirm" ? t("confirm") : t("continue")}
    </Button>
  );
}

"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { useNavigate } from "@/components/shell/use-navigate";
import { Button } from "@/components/ui/button";
import { Card, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user/user-avatar";
import { safeNextPath } from "@/config/routes";

import { GoogleSteps } from "./google-steps";
import { LoginPanel } from "./login-panel";
import { useViewer } from "./session-provider";
import { useLogout } from "./use-logout";

/** Why a Google sign-in came back here (`?google=<code>`), one message each (`Login.google.errors`). */
const GOOGLE_ERRORS = ["unavailable", "forbidden-origin", "rate-limited", "cancelled", "state-mismatch", "failed", "email-unverified"] as const;
type GoogleError = (typeof GOOGLE_ERRORS)[number];
const asGoogleError = (code: string | null): GoogleError | null =>
  code === null ? null : (GOOGLE_ERRORS as readonly string[]).includes(code) ? (code as GoogleError) : "failed";

/**
 * The /login page's card: the login panel, then back to `?next=` (a local path only). Already
 * logged in, it says so and offers to continue or log out; signed in with Google without a linked
 * account, it shows the Google steps. A failed Google sign-in comes back with `?google=<reason>`.
 */
export function LoginPageView() {
  const t = useTranslations("Login");
  const a = useTranslations("Account");
  const { navigate } = useNavigate();
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const googleError = asGoogleError(params.get("google"));
  const viewer = useViewer();
  const session = viewer?.session;
  const logOut = useLogout();
  const [leaving, setLeaving] = useState(false);

  return (
    <Card as="section" padding="lg" flushOnPhone aria-labelledby="login-title">
      <h1 id="login-title" className="font-display text-xl font-semibold">
        {t("title")}
      </h1>
      {viewer === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : viewer.google && !viewer.google.account ? (
        <>
          <CardDescription>{t("finish.description")}</CardDescription>
          <GoogleSteps google={viewer.google} session={viewer.session} onDone={() => navigate(next, { replace: true })} />
        </>
      ) : session ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-center gap-3 text-sm">
            <UserAvatar user={session.user} size="md" decorative />
            {t("already", { name: session.account })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" nativeButton={false} render={<Link href={next} />}>
              {t("continue")}
            </Button>
            <Button
              variant="secondary"
              loading={leaving}
              onClick={() => {
                setLeaving(true);
                void logOut().finally(() => setLeaving(false));
              }}
            >
              {a("logOut")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <CardDescription>{t("description")}</CardDescription>
          {googleError ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`google.errors.${googleError}`)}
            </p>
          ) : null}
          <LoginPanel onSuccess={() => navigate(next, { replace: true })} next={next} />
        </>
      )}
    </Card>
  );
}

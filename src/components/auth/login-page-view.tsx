"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Card, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user/user-avatar";
import { safeNextPath } from "@/config/routes";

import { LoginPanel } from "./login-panel";
import { useSession } from "./session-provider";
import { useLogout } from "./use-logout";

/**
 * The /login page's card: the login panel, then back to `?next=` (a local path only). Already
 * logged in, it says so and offers to continue or log out.
 */
export function LoginPageView() {
  const t = useTranslations("Login");
  const a = useTranslations("Account");
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const session = useSession();
  const logOut = useLogout();

  return (
    <Card as="section" padding="lg" flushOnPhone aria-labelledby="login-title">
      <h1 id="login-title" className="text-xl font-semibold">
        {t("title")}
      </h1>
      {session === undefined ? (
        <Skeleton className="h-40 w-full" />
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
            <Button variant="secondary" onClick={() => void logOut()}>
              {a("logOut")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <CardDescription>{t("description")}</CardDescription>
          <LoginPanel onSuccess={() => router.replace(next)} />
        </>
      )}
    </Card>
  );
}

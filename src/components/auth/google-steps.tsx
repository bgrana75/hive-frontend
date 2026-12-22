"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { CheckIcon } from "@/components/ui/icons";
import type { Viewer } from "@/domain/session/session";

import { AppAuthorityPanel } from "./app-authority-panel";
import { LinkAccountPanel } from "./login-panel";

/**
 * After a Google sign-in: the guided steps (docs/AUTH.md §9).
 * 1. Signed in with Google (the email, shown to its owner only).
 * 2. Link your Hive account: prove it with a wallet signature, once.
 * 3. Optional: stop the wallet prompts, by granting the app account posting authority.
 * Shown in the login dialog for a Google sign-in without a link, and on the settings page.
 */
export function GoogleSteps({
  google,
  session,
  onDone,
}: {
  google: NonNullable<Viewer["google"]>;
  session: Viewer["session"];
  onDone?: () => void;
}) {
  const t = useTranslations("GoogleSteps");
  const linked = google.account;
  return (
    <ol className="flex flex-col gap-4" data-slot="google-steps">
      <Step number={1} done title={t("signedIn.title")}>
        <p className="text-sm text-muted-foreground">{t("signedIn.body", { email: google.email })}</p>
      </Step>
      <Step number={2} done={Boolean(linked)} title={t("link.title")}>
        {linked ? (
          <p className="text-sm text-muted-foreground">{t("link.done", { account: linked })}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{t("link.body")}</p>
            <LinkAccountPanel onSuccess={() => undefined} />
          </div>
        )}
      </Step>
      <Step number={3} done={session?.signing === "server"} title={t("authority.title")} muted={!linked}>
        {linked && session ? (
          <AppAuthorityPanel
            account={linked}
            state={session.signingState === "server" ? "granted" : session.signingState === "no-authority" ? "missing" : "unknown"}
            canGrant
            reauthRequired={false}
            onDone={onDone}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{t("authority.later")}</p>
        )}
      </Step>
    </ol>
  );
}

function Step({ number, done, muted = false, title, children }: { number: number; done: boolean; muted?: boolean; title: string; children: ReactNode }) {
  const t = useTranslations("GoogleSteps");
  return (
    <li className={cn("flex gap-3", muted && "opacity-70")} data-slot="google-step" data-done={done}>
      <span
        aria-hidden
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold",
          done ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted text-muted-foreground",
        )}
      >
        {done ? <CheckIcon className="size-4" /> : number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="text-sm font-semibold">
          <span className="sr-only">{t(done ? "stepDone" : "step", { number })} </span>
          {title}
        </h3>
        {children}
      </div>
    </li>
  );
}

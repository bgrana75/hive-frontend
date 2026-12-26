"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import type { LinkSettings } from "@/domain/account-link/account-link";
import { unlink } from "@/domain/account-link/account-link.actions";
import { refreshViewer } from "@/domain/session/session.actions";

import type { AuthorityState } from "@/domain/app-authority/app-authority";

import { AccountKeysCard } from "@/components/account-creation/account-keys-card";

import { AppAuthorityPanel } from "./app-authority-panel";
import { GoogleSignInButton } from "./google-sign-in-button";
import { GoogleSteps } from "./google-steps";
import { useSetViewer, useViewer } from "./session-provider";
import { useLogout } from "./use-logout";

/**
 * The /settings page (docs/AUTH.md §9): how the user is signed in (the Google email is shown to
 * its owner only), the linked Hive account with Unlink, how actions are signed in plain words, the
 * app account's authority with Grant / Revoke, and logging out here or on all devices.
 */
export function AccountSettings({
  settings,
  language = null,
  install = null,
  voting = null,
  notifications = null,
  content = null,
  privacy = null,
}: {
  settings: LinkSettings;
  language?: ReactNode;
  install?: ReactNode;
  voting?: ReactNode;
  notifications?: ReactNode;
  content?: ReactNode;
  privacy?: ReactNode;
}) {
  const t = useTranslations("Settings");
  const k = useTranslations("AccountKeys");
  const viewer = useViewer();
  const session = viewer?.session ?? null;
  // An account unlinked on this page: its on-chain authority may remain, so its revoke is offered.
  const [unlinked, setUnlinked] = useState<{ account: string; authority: AuthorityState } | null>(null);
  const google = settings.email ? { email: settings.email, account: settings.account, authority: settings.authority } : null;
  // Created by this site, keys held until claimed (docs/AUTH.md §10): no unlink, no revoke.
  const custodial = Boolean(session?.custodial && google?.account);

  return (
    <div className="flex flex-col gap-3.5" data-slot="account-settings">
      <h1 className="font-display text-xl font-semibold">{t("title")}</h1>

      <Card as="section" aria-labelledby="settings-sign-in">
        <CardTitle>
          <span id="settings-sign-in">{t("signIn.title")}</span>
        </CardTitle>
        {google ? (
          <>
            <CardDescription>{t("signIn.google", { email: google.email })}</CardDescription>
            <p className="text-xs text-muted-foreground">{t("signIn.private")}</p>
            {google.account ? (
              custodial ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">{t("signIn.linked", { account: google.account })}</p>
                  <p className="text-sm text-muted-foreground">{k("noUnlink")}</p>
                </div>
              ) : (
                <LinkedAccount account={google.account} recentSignIn={settings.recentSignIn} onUnlinked={setUnlinked} />
              )
            ) : (
              <GoogleSteps google={google} session={null} />
            )}
          </>
        ) : (
          <CardDescription>{t("signIn.wallet", { account: settings.account ?? "" })}</CardDescription>
        )}
      </Card>

      {settings.account ? (
        <Card as="section" aria-labelledby="settings-signing">
          <CardTitle>
            <span id="settings-signing">{t("signing.title")}</span>
          </CardTitle>
          <CardDescription>{t(`signing.state.${session?.signingState ?? "wallet-login"}`, { app: `@${SITE.appAccount}` })}</CardDescription>
          {/* Remove is offered to every session whose account has granted, Google or wallet; Grant
              only to Google-linked sessions (wallet-only users sign in their wallet). */}
          {settings.authority && !custodial && (google || settings.authority !== "missing") ? (
            <AppAuthorityPanel
              account={settings.account}
              state={settings.authority}
              canGrant={Boolean(google)}
              reauthRequired={!settings.recentSignIn}
            />
          ) : null}
          {!google ? <p className="text-sm text-muted-foreground">{t("signing.walletOnly")}</p> : null}
        </Card>
      ) : null}

      {custodial && settings.account ? <AccountKeysCard account={settings.account} /> : null}

      {unlinked && unlinked.authority !== "missing" ? (
        <Card as="section" aria-labelledby="settings-unlinked">
          <CardTitle>
            <span id="settings-unlinked">{t("unlinked.title", { account: unlinked.account, app: `@${SITE.appAccount}` })}</span>
          </CardTitle>
          <CardDescription>{t("unlinked.body", { account: unlinked.account, app: `@${SITE.appAccount}` })}</CardDescription>
          <AppAuthorityPanel account={unlinked.account} state={unlinked.authority} canGrant={false} reauthRequired={false} />
        </Card>
      ) : null}

      {language}

      {install}

      {voting}

      {notifications}

      {content}

      {privacy}

      <DevicesCard />
    </div>
  );
}

/** The linked Hive account, and Unlink behind a confirmation that explains what stays on chain. */
function LinkedAccount({
  account,
  recentSignIn,
  onUnlinked,
}: {
  account: string;
  recentSignIn: boolean;
  onUnlinked: (unlinked: { account: string; authority: AuthorityState }) => void;
}) {
  const t = useTranslations("Settings");
  const router = useRouter();
  const setViewer = useSetViewer();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const app = `@${SITE.appAccount}`;

  const confirm = async () => {
    setBusy(true);
    const result = await unlink();
    setBusy(false);
    if (!result.success) {
      toast.error(t(`unlink.errors.${result.error === "reauth-required" || result.error === "custodial" ? result.error : "failed"}`));
      return;
    }
    setOpen(false);
    if (result.data.account) onUnlinked({ account: result.data.account, authority: result.data.authority });
    const viewer = await refreshViewer();
    if (viewer.success) setViewer(viewer.data);
    router.refresh();
    toast(t("unlink.done", { account }), { id: "unlink" });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">{t("signIn.linked", { account })}</p>
      {recentSignIn ? (
        <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
          {t("unlink.button")}
        </Button>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">{t("unlink.reauth")}</p>
          <GoogleSignInButton intent="confirm" next={routes.settings()} />
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("unlink.confirmTitle", { account })}</DialogTitle>
            <DialogDescription>{t("unlink.confirmBody", { account, app })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>{t("unlink.cancel")}</DialogClose>
            <Button variant="primary" loading={busy} onClick={() => void confirm()}>
              {t("unlink.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DevicesCard() {
  const t = useTranslations("Settings");
  const a = useTranslations("Account");
  const router = useRouter();
  const logOut = useLogout();
  const [leaving, setLeaving] = useState<"this-device" | "everywhere" | null>(null);
  const leave = (scope: "this-device" | "everywhere") => {
    setLeaving(scope);
    void logOut(scope)
      .then(() => router.replace(routes.home()))
      .finally(() => setLeaving(null));
  };
  return (
    <Card as="section" aria-labelledby="settings-devices">
      <CardTitle>
        <span id="settings-devices">{t("devices.title")}</span>
      </CardTitle>
      <CardDescription>{t("devices.body")}</CardDescription>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" loading={leaving === "this-device"} disabled={leaving !== null} onClick={() => leave("this-device")}>
          {a("logOut")}
        </Button>
        <Button variant="secondary" loading={leaving === "everywhere"} disabled={leaving !== null} onClick={() => leave("everywhere")}>
          {a("logOutEverywhere")}
        </Button>
      </div>
    </Card>
  );
}

/** The settings page while the user's part streams in. */
export function AccountSettingsSkeleton() {
  return (
    <div className="flex flex-col gap-3.5">
      <Skeleton className="h-7 w-40" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  );
}

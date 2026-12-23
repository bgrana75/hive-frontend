"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SITE } from "@/config/site";
import type { AuthorityState } from "@/domain/app-authority/app-authority";
import { WALLET_PROVIDERS } from "@/domain/session/session";

import { GoogleSignInButton } from "./google-sign-in-button";
import { ProviderRow, useWalletAvailability } from "./login-panel";
import { useAppAuthority } from "./use-app-authority";

/**
 * The app account's posting authority over the user's account (docs/AUTH.md §4, §9): what it can and
 * cannot do, in plain words; whether it is granted now; Grant (Google-linked users, after a recent
 * Google sign-in) and "Remove authority". Both are signed in the user's own wallet with the active key.
 *
 * "Remove authority" is offered whenever the authority is (or may be: no node answered) on chain,
 * for every kind of session and whether or not server signing is on; it never needs a recent Google
 * sign-in (it only takes power away, and only the account's active key can sign it). Without a
 * wallet in this browser it asks which one to connect (HiveAuth works on a phone) and says that any
 * Hive wallet can remove it too. Used by step 3 of the Google steps and by the settings page.
 */
export function AppAuthorityPanel({
  account,
  state,
  canGrant,
  reauthRequired,
  onDone,
}: {
  account: string;
  state: AuthorityState;
  /** Grant is offered (a Google-linked session). Remove is always offered when granted or unknown. */
  canGrant: boolean;
  /** Granting needs a fresh Google sign-in first. */
  reauthRequired: boolean;
  onDone?: () => void;
}) {
  const t = useTranslations("Authority");
  const w = useTranslations("Wallet");
  const { status, run, reset } = useAppAuthority(account);
  const availability = useWalletAvailability();
  const app = `@${SITE.appAccount}`;
  const busy = status.step === "preparing" || status.step === "wallet" || status.step === "confirming";
  const shown: AuthorityState = status.step === "done" ? (status.change === "grant" ? "granted" : "missing") : state;

  return (
    <div className="flex flex-col gap-3" data-slot="app-authority" data-state={shown}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t("title", { app })}</span>
        <Badge variant={shown === "granted" ? "primary" : "outline"}>{t(`state.${shown}`)}</Badge>
      </div>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>{t("can", { app })}</li>
        <li>{t("cannot", { app })}</li>
        <li>{t("revocable")}</li>
        <li>{t("activeKey")}</li>
      </ul>

      {status.step === "connect" ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">{t("connect", { account })}</p>
          <ul className="flex flex-col gap-2">
            {WALLET_PROVIDERS.map((provider) => (
              <ProviderRow
                key={provider}
                purpose="connect"
                provider={provider}
                availability={availability?.[provider] ?? null}
                active={false}
                disabled={false}
                onUse={() => void run(status.change, provider)}
              />
            ))}
          </ul>
        </div>
      ) : null}

      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {busy ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            {t(`progress.${status.step}`)}
          </p>
        ) : null}
        {status.step === "done" ? <p className="text-sm">{t(`done.${status.change}`, { app })}</p> : null}
        {status.step === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${status.error}`, { app, wallet: w("generic") })}
          </p>
        ) : null}
        {status.step === "error" && status.error === "reauth-required" ? <GoogleSignInButton intent="confirm" /> : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {shown !== "granted" && canGrant ? (
          reauthRequired ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t("reauth")}</p>
              <GoogleSignInButton intent="confirm" />
            </div>
          ) : (
            <Button variant="primary" loading={busy && status.change === "grant"} disabled={busy} onClick={() => void run("grant")}>
              {t("grant", { app })}
            </Button>
          )
        ) : null}
        {shown !== "missing" ? (
          <Button
            variant="secondary"
            loading={busy && status.change === "revoke"}
            disabled={busy}
            onClick={() => void run("revoke")}
            data-slot="remove-authority"
          >
            {t("remove")}
          </Button>
        ) : null}
        {status.step === "error" || status.step === "connect" ? (
          <Button variant="ghost" onClick={reset}>
            {t("cancel")}
          </Button>
        ) : null}
        {onDone ? (
          <Button variant="ghost" onClick={onDone} disabled={busy}>
            {status.step === "done" || shown === "granted" ? t("finish") : t("skip")}
          </Button>
        ) : null}
      </div>
      {shown !== "missing" ? <p className="text-xs text-muted-foreground">{t("removeHint", { app })}</p> : null}
    </div>
  );
}

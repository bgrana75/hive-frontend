"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";

import { PROVIDER_INSTALL_URL, providerAvailability, type ProviderAvailability } from "@/chain";
import { TextField } from "@/components/form/text-field";
import { Button } from "@/components/ui/button";
import { ExternalLinkIcon } from "@/components/ui/icons";
import { QrCode } from "@/components/ui/qr-code";
import { Spinner } from "@/components/ui/spinner";
import { useWalletPrompt } from "@/components/wallet/use-wallet-prompt";
import { isAccountName } from "@/domain/content/hive-identifiers";
import { normaliseAccountInput, WALLET_PROVIDERS, type Session, type WalletProvider } from "@/domain/session/session";

import { GoogleSignInButton } from "./google-sign-in-button";
import { useViewer } from "./session-provider";
import { useLinkAccount, useWalletLogin, type LoginError, type LoginStatus, type ProofPurpose } from "./use-wallet-login";

/** Where the last account name typed is remembered on this device, to prefill the field. */
const LAST_ACCOUNT_KEY = "last-login-account";
/** Extensions inject their global a moment after the page loads; availability is checked again then. */
const RECHECK_AFTER_MS = 800;

const noSubscription = () => () => {};
/** The page the user is on, to come back to after a Google sign-in. */
export const currentPath = () => (typeof window === "undefined" ? undefined : `${window.location.pathname}${window.location.search}`);
const readLastAccount = () => window.localStorage.getItem(LAST_ACCOUNT_KEY) ?? "";

/** Errors about the account name, shown under the field rather than under the wallets. */
const ACCOUNT_ERRORS: ReadonlySet<LoginError> = new Set(["invalid-account", "account-not-found", "unsupported-authority"]);

/** Which wallets can be used in this browser, checked after mount and once more a moment later. */
export function useWalletAvailability(): Record<WalletProvider, ProviderAvailability> | null {
  const [availability, setAvailability] = useState<Record<WalletProvider, ProviderAvailability> | null>(null);
  useEffect(() => {
    const check = () =>
      setAvailability(Object.fromEntries(WALLET_PROVIDERS.map((provider) => [provider, providerAvailability(provider)])) as Record<
        WalletProvider,
        ProviderAvailability
      >);
    const first = setTimeout(check, 0);
    const again = setTimeout(check, RECHECK_AFTER_MS);
    return () => {
      clearTimeout(first);
      clearTimeout(again);
    };
  }, []);
  return availability;
}

/**
 * Log in with a Hive wallet (docs/AUTH.md §2): the account name, then a wallet. Each wallet row
 * says whether it can be used in this browser (ready, not installed with a link to get it, not
 * supported here). While the wallet is asked, the row shows it is waiting; HiveAuth shows a QR code
 * for a phone and, on a phone, a button that opens the wallet app. Below the wallets, "Continue
 * with Google" when this site offers it (`next`: where to come back to). Used by the login dialog
 * and the /login page.
 */
export function LoginPanel({ onSuccess, next }: { onSuccess: (session: Session) => void; next?: string }) {
  const t = useTranslations("Login");
  const viewer = useViewer();
  const { status, login, reset } = useWalletLogin(onSuccess);
  return (
    <WalletProofForm purpose="login" status={status} prove={login} reset={reset}>
      {viewer?.googleOffered ? (
        <div className="flex flex-col gap-2" data-slot="google-sign-in">
          <p className="text-center text-xs text-muted-foreground">{t("google.or")}</p>
          <GoogleSignInButton next={next} />
          <p className="text-xs text-muted-foreground">{t("google.hint")}</p>
        </div>
      ) : null}
    </WalletProofForm>
  );
}

/**
 * Link a Hive account to the signed-in Google account (docs/AUTH.md §3): the same form as wallet
 * login, but the wallet signs a "link" challenge bound to this Google account. Step 2 of the
 * Google steps, and the settings page.
 */
export function LinkAccountPanel({ onSuccess }: { onSuccess: (account: string) => void }) {
  const { status, login, reset } = useLinkAccount(onSuccess);
  return <WalletProofForm purpose="link" status={status} prove={login} reset={reset} />;
}

/** The account field, the wallet rows, progress and errors: shared by login and linking. */
function WalletProofForm({
  purpose,
  status,
  prove,
  reset,
  children,
}: {
  purpose: ProofPurpose;
  status: LoginStatus;
  prove: (account: string, provider: WalletProvider) => Promise<void>;
  reset: () => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations("Login");
  const w = useTranslations("Wallet");
  const availability = useWalletAvailability();
  // Until the user types, the field shows the account used last on this device (read after
  // hydration: the server cannot know it).
  const lastAccount = useSyncExternalStore(noSubscription, readLastAccount, () => "");
  const [typed, setAccount] = useState<string | null>(null);
  const account = typed ?? lastAccount;
  const [touched, setTouched] = useState(false);
  const prompt = useWalletPrompt();

  const name = normaliseAccountInput(account);
  const validName = isAccountName(name);
  const busy = status.step === "challenge" || status.step === "wallet" || status.step === "verifying";
  const error = status.step === "error" ? status.error : null;
  const accountError =
    touched && name !== "" && !validName ? t("errors.invalid-account") : error && ACCOUNT_ERRORS.has(error) ? t(`errors.${error}`) : undefined;

  const start = (provider: WalletProvider) => {
    setTouched(true);
    if (!validName || busy) return;
    window.localStorage.setItem(LAST_ACCOUNT_KEY, name);
    void prove(name, provider);
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const firstReady = WALLET_PROVIDERS.find((provider) => availability?.[provider] === "ready");
    if (firstReady) start(firstReady);
  };

  const hiveAuthLink = prompt.kind === "waiting" && prompt.purpose === "login" ? prompt.hiveAuthLink : undefined;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" data-slot={purpose === "link" ? "link-panel" : "login-panel"} noValidate>
      <TextField
        label={t("account.label")}
        hint={t("account.hint")}
        placeholder={t("account.placeholder")}
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={account}
        onChange={(event) => {
          setAccount(event.target.value);
          if (status.step === "error") reset();
        }}
        onBlur={() => setTouched(true)}
        error={accountError}
        disabled={busy}
      />

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">{t("wallets.heading")}</h3>
        <ul className="flex flex-col gap-2" aria-label={t("wallets.heading")}>
          {WALLET_PROVIDERS.map((provider) => (
            <ProviderRow
              key={provider}
              purpose={purpose}
              provider={provider}
              availability={availability?.[provider] ?? null}
              active={busy && status.provider === provider}
              disabled={busy || !validName}
              onUse={() => start(provider)}
            />
          ))}
        </ul>
      </div>

      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {busy ? <LoginProgress purpose={purpose} step={status.step} provider={status.provider} hiveAuthLink={hiveAuthLink} /> : null}
        {status.step === "error" && !ACCOUNT_ERRORS.has(status.error) ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${status.error}`, { wallet: w(`names.${status.provider}`) })}
          </p>
        ) : null}
        {status.step === "error" && status.error === "reauth-required" ? <GoogleSignInButton intent="confirm" next={currentPath()} /> : null}
      </div>

      <p className="text-xs text-muted-foreground">{t("keysNote")}</p>
      {children}
    </form>
  );
}

/** One wallet: its state in this browser and its action (log in / link / connect, or "Get it"). */
export function ProviderRow({
  purpose,
  provider,
  availability,
  active,
  disabled,
  onUse,
}: {
  purpose: ProofPurpose | "connect";
  provider: WalletProvider;
  availability: ProviderAvailability | null;
  active: boolean;
  disabled: boolean;
  onUse: () => void;
}) {
  const t = useTranslations("Login");
  const w = useTranslations("Wallet");
  const installUrl = PROVIDER_INSTALL_URL[provider];
  const hint =
    availability === null
      ? t("wallets.checking")
      : availability === "ready"
        ? t(`wallets.ready.${provider}`)
        : availability === "not-installed"
          ? t("wallets.notInstalled")
          : t("wallets.unsupportedBrowser");
  return (
    <li
      data-slot="wallet-row"
      data-provider={provider}
      data-availability={availability ?? "checking"}
      className="flex items-center gap-3 rounded-lg border border-border px-3 py-2"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold">{w(`names.${provider}`)}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>
      {availability === "ready" ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={active}
          disabled={disabled && !active}
          onClick={onUse}
          aria-label={t(`wallets.use.${purpose}`, { wallet: w(`names.${provider}`) })}
        >
          {t(`wallets.action.${purpose}`)}
        </Button>
      ) : availability === "not-installed" && installUrl ? (
        <Button size="sm" variant="ghost" nativeButton={false} render={<a href={installUrl} target="_blank" rel="noopener noreferrer" />}>
          {t("wallets.get")}
          <ExternalLinkIcon aria-hidden />
        </Button>
      ) : null}
    </li>
  );
}

/** What the panel shows while a login runs; exported for /dev/ui. */
export function LoginProgress({
  purpose = "login",
  step,
  provider,
  hiveAuthLink,
}: {
  purpose?: ProofPurpose;
  step: "challenge" | "wallet" | "verifying";
  provider: WalletProvider;
  hiveAuthLink: string | undefined;
}) {
  const t = useTranslations("Login");
  const w = useTranslations("Wallet");
  const wallet = w(`names.${provider}`);
  if (step === "wallet" && provider === "hiveauth" && hiveAuthLink) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-border p-4 text-center" data-slot="hiveauth-request">
        <p className="text-sm font-semibold">{t("progress.hiveAuthScan")}</p>
        <QrCode value={hiveAuthLink} label={t("progress.hiveAuthQrLabel")} />
        <p className="text-sm text-muted-foreground">{t("progress.hiveAuthPhone")}</p>
        <Button variant="primary" nativeButton={false} render={<a href={hiveAuthLink} />}>
          {t("progress.hiveAuthOpen")}
        </Button>
      </div>
    );
  }
  const text =
    step === "challenge" ? t(`progress.challenge.${purpose}`) : step === "verifying" ? t("progress.verifying") : t("progress.approve", { wallet });
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner />
      {text}
    </p>
  );
}

"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { useSetViewer } from "@/components/auth/session-provider";
import { CheckboxField } from "@/components/form/choice-field";
import { LegalNote } from "@/components/legal/legal-links";
import { TextField } from "@/components/form/text-field";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { StatusNote } from "@/components/ui/status-note";
import { toast } from "@/components/ui/toast";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";
import type { CreationStatus, NameAvailability } from "@/domain/account-creation/account-creation";
import {
  cancelNewAccount,
  checkAccountName,
  confirmCreatedAccount,
  getMyAccountCreation,
  requestNewAccount,
} from "@/domain/account-creation/account-creation.actions";
import { checkNewAccountName } from "@/domain/account-creation/account-name-policy";
import type { ActionResult, Viewer } from "@/domain/session/session";
import { refreshViewer } from "@/domain/session/session.actions";

/** How often the waiting page asks again (the queue moves about once a day; creating takes seconds). */
export const CREATION_POLL_MS = { waiting: 60_000, creating: 5_000 } as const;
/** The pause after typing before the name is checked on the server. */
const NAME_CHECK_DELAY_MS = 400;

/** The Server Actions the panel calls; a demo or a test passes its own. */
export interface CreateAccountDeps {
  status: () => Promise<ActionResult<CreationStatus>>;
  check: (input: { name: string }) => Promise<ActionResult<NameAvailability>>;
  request: (input: { name: string; consent: boolean }) => Promise<ActionResult<CreationStatus>>;
  cancel: () => Promise<ActionResult<CreationStatus>>;
  confirm: () => Promise<ActionResult>;
  refresh: () => Promise<ActionResult<Viewer>>;
}

const SERVER_DEPS: CreateAccountDeps = {
  status: getMyAccountCreation,
  check: checkAccountName,
  request: requestNewAccount,
  cancel: cancelNewAccount,
  confirm: confirmCreatedAccount,
  refresh: refreshViewer,
};

/**
 * A new Hive account for a Google sign-in without one (docs/AUTH.md §10): what the person gets and
 * what waits until they claim their keys, the name with live checks, the consent, then their place
 * in the queue (polled) until the account exists and the session acts for it.
 */
export function CreateAccountPanel({
  initial,
  recentSignIn,
  deps = SERVER_DEPS,
}: {
  initial: CreationStatus;
  /** Asking needs a recent Google sign-in (as linking does). */
  recentSignIn: boolean;
  deps?: CreateAccountDeps;
}) {
  const t = useTranslations("AccountCreation");
  const setViewer = useSetViewer();
  const [status, setStatus] = useState(initial);
  const confirmed = useRef(false);

  // Polls while queued: rarely while waiting, often while the account is being created.
  useEffect(() => {
    if (status.kind !== "queued") return;
    const timer = setTimeout(() => {
      void deps.status().then((result) => {
        if (result.success) setStatus(result.data);
      });
    }, CREATION_POLL_MS[status.state]);
    return () => clearTimeout(timer);
  }, [status, deps]);

  // Created: the session now acts for the new account (token rotated, viewer read again).
  useEffect(() => {
    if (status.kind !== "created" || confirmed.current) return;
    confirmed.current = true;
    void deps
      .confirm()
      .then(() => deps.refresh())
      .then((viewer) => {
        if (viewer.success) setViewer(viewer.data);
      });
  }, [status, deps, setViewer]);

  switch (status.kind) {
    case "unavailable":
      return (
        <PanelCard title={t("title")}>
          <StatusNote>{t(`refusals.${status.refusal}`)}</StatusNote>
        </PanelCard>
      );
    case "queued":
      return <QueuedView status={status} deps={deps} onChange={setStatus} />;
    case "created":
      return (
        <PanelCard title={t("created.title", { account: status.account })}>
          <CardDescription>{t("created.body")}</CardDescription>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" nativeButton={false} render={<Link href={routes.home()} />}>
              {t("created.start")}
            </Button>
            <Button variant="secondary" nativeButton={false} render={<Link href={routes.settings()} />}>
              {t("created.settings")}
            </Button>
          </div>
        </PanelCard>
      );
    case "failed":
    case "eligible":
      return (
        <PanelCard title={t("title")}>
          {status.kind === "failed" ? <StatusNote>{t(`failed.${status.reason}`, { account: status.account })}</StatusNote> : null}
          <CardDescription>{t("intro", { siteName: SITE.name })}</CardDescription>
          <WhatYouGet />
          {recentSignIn ? (
            <RequestForm deps={deps} onQueued={setStatus} />
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t("reauth")}</p>
              <GoogleSignInButton intent="confirm" next={routes.newAccount()} />
            </div>
          )}
        </PanelCard>
      );
  }
}

function PanelCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card as="section" aria-labelledby="create-account-title" data-slot="create-account">
      <CardTitle>
        <span id="create-account-title">{title}</span>
      </CardTitle>
      {children}
    </Card>
  );
}

/** The plain-words explanation of custody, before anything is asked. */
function WhatYouGet() {
  const t = useTranslations("AccountCreation.what");
  const points = ["account", "social", "custody", "money", "once"] as const;
  return (
    <div className="flex flex-col gap-1.5" data-slot="create-account-what">
      <h3 className="text-sm font-semibold">{t("title")}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        {points.map((point) => (
          <li key={point}>{t(point, { siteName: SITE.name })}</li>
        ))}
      </ul>
    </div>
  );
}

/** A name's availability as the server last answered it (for that exact name). */
type ServerAnswer = { name: string; result: NameAvailability };

function RequestForm({ deps, onQueued }: { deps: CreateAccountDeps; onQueued: (status: CreationStatus) => void }) {
  const t = useTranslations("AccountCreation");
  const [input, setInput] = useState("");
  const [consent, setConsent] = useState(false);
  const [answer, setAnswer] = useState<ServerAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The chain rules and our policy answer at once, in the browser; availability after a pause.
  const typed = input.trim().toLowerCase();
  const local = typed ? checkNewAccountName(typed) : null;
  const candidate = local?.ok ? local.name : null;
  useEffect(() => {
    if (!candidate) return;
    let live = true;
    const timer = setTimeout(() => {
      void deps.check({ name: candidate }).then((result) => {
        if (live) setAnswer({ name: candidate, result: result.success ? result.data : { available: false, reason: "unknown" } });
      });
    }, NAME_CHECK_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [candidate, deps]);

  const result: NameAvailability | null = local && !local.ok ? { available: false, reason: local.reason } : answer?.name === candidate ? answer.result : null;
  const checking = candidate !== null && result === null;
  const available = candidate !== null && result?.available === true;
  const nameError = result && !result.available ? t(`name.reasons.${result.reason}`, { name: typed }) : undefined;
  const nameHint = checking ? t("name.checking", { name: candidate }) : available ? t("name.available", { name: candidate }) : t("name.hint");

  const submit = async () => {
    if (!available || !candidate) return;
    if (!consent) {
      setError(t("errors.consent-required"));
      return;
    }
    setBusy(true);
    setError(null);
    const queued = await deps.request({ name: candidate, consent });
    setBusy(false);
    if (queued.success) {
      onQueued(queued.data);
      return;
    }
    const key = queued.error ?? "unavailable";
    if (key in REFUSAL_KEYS) setError(t(`refusals.${key as keyof typeof REFUSAL_KEYS}`));
    else setError(t(`errors.${(key in ERROR_KEYS ? key : "unavailable") as keyof typeof ERROR_KEYS}`));
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-slot="create-account-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <TextField
        label={t("name.label")}
        hint={nameError ? undefined : nameHint}
        error={nameError}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={16}
        required
      />
      <CheckboxField label={t("consent", { siteName: SITE.name })} checked={consent} onCheckedChange={(checked) => setConsent(checked === true)} />
      <LegalNote message="newAccount" />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="self-start" loading={busy} disabled={!available}>
        {t("submit")}
      </Button>
    </form>
  );
}

/** Error keys the form can show (the rest read as `unavailable`). */
const ERROR_KEYS = {
  "consent-required": true,
  "reauth-required": true,
  "name-unavailable": true,
  unknown: true,
  "not-cancellable": true,
  "rate-limited": true,
  unavailable: true,
} as const;
const REFUSAL_KEYS = { "switched-off": true, "not-gmail": true, "already-linked": true, "already-created": true, "queue-full": true } as const;

function QueuedView({
  status,
  deps,
  onChange,
}: {
  status: Extract<CreationStatus, { kind: "queued" }>;
  deps: CreateAccountDeps;
  onChange: (status: CreationStatus) => void;
}) {
  const t = useTranslations("AccountCreation");
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    const result = await deps.cancel();
    setBusy(false);
    if (!result.success) {
      toast.error(t(`errors.${(result.error && result.error in ERROR_KEYS ? result.error : "unavailable") as keyof typeof ERROR_KEYS}`));
      return;
    }
    toast(t("queue.left"));
    onChange(result.data);
  };
  return (
    <PanelCard title={t("queue.title", { account: status.account })}>
      {status.state === "creating" ? (
        <p aria-live="polite" className="flex items-center gap-2 text-sm">
          <Spinner />
          {t("queue.creating")}
        </p>
      ) : (
        <div className="flex flex-col gap-1" aria-live="polite">
          <p className="text-sm font-medium">{t("queue.position", { position: status.position })}</p>
          <p className="text-sm text-muted-foreground">
            {status.wait.kind === "soon" ? t("queue.soon") : t("queue.days", { days: status.wait.days, siteName: SITE.name })}
          </p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t("queue.safeToClose")}</p>
      {status.state === "waiting" ? (
        <Button variant="secondary" className="self-start" loading={busy} onClick={() => void leave()}>
          {t("queue.leave")}
        </Button>
      ) : null}
    </PanelCard>
  );
}

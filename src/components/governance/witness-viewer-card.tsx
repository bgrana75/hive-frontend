"use client";

import { useTranslations } from "next-intl";

import { UserLink } from "@/components/user/user-link";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { ProxyIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { GOVERNANCE, witnessVotesLeft } from "@/domain/governance/governance";
import { toUserRef } from "@/domain/user/user";

import { useGovernanceViewer } from "./governance-viewer";

/**
 * Above the witnesses: the viewer's own state. Logged out: why to log in. Logged in: "You vote for
 * n of 30" and the votes left, with Set a proxy; with a proxy: whom their votes follow, why voting is
 * off, and Clear proxy.
 */
export function WitnessViewerCard() {
  const t = useTranslations("Governance.viewer");
  const { state, setProxy, clearProxy, login } = useGovernanceViewer();
  return (
    <Card as="section" flushOnPhone aria-labelledby="witness-viewer-title" data-slot="witness-viewer-card">
      <CardTitle id="witness-viewer-title">{t("title")}</CardTitle>
      {state.status === "logged-out" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardDescription>{t("loggedOut")}</CardDescription>
          <Button size="sm" variant="primary" onClick={login}>
            {t("logIn")}
          </Button>
        </div>
      ) : state.status === "loading" ? (
        <div role="status" aria-label={t("loading")} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      ) : state.status === "error" ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("error")}
        </p>
      ) : state.governance.proxy ? (
        <div className="flex flex-col gap-2.5">
          <p className="text-sm font-semibold">
            {t.rich("proxy", { proxy: state.governance.proxy, link: () => <UserLink user={toUserRef(state.governance.proxy ?? "")} variant="strong" /> })}
          </p>
          <CardDescription>{t("proxyExplain")}</CardDescription>
          <div>
            <Button size="sm" onClick={clearProxy}>
              {t("clearProxy")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5 text-sm">
            <p className="font-semibold">{t("count", { count: state.governance.witnessVotes.length, max: GOVERNANCE.maxWitnessVotes })}</p>
            <p className="text-muted-foreground">{t("left", { count: witnessVotesLeft(state.governance) })}</p>
          </div>
          <Button size="sm" onClick={setProxy}>
            <ProxyIcon aria-hidden />
            {t("setProxy")}
          </Button>
        </div>
      )}
    </Card>
  );
}

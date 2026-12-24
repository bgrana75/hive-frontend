"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { SITE } from "@/config/site";

/**
 * Settings → Account keys, for an account this site created and still holds the keys of
 * (docs/AUTH.md §10). Claiming is stage 2: the button is shown, disabled, with what it will do.
 */
export function AccountKeysCard({ account }: { account: string }) {
  const t = useTranslations("AccountKeys");
  return (
    <Card as="section" aria-labelledby="settings-account-keys" data-slot="account-keys">
      <div className="flex flex-wrap items-center gap-2">
        <CardTitle>
          <span id="settings-account-keys">{t("title")}</span>
        </CardTitle>
        <Badge variant="outline">{t("status", { siteName: SITE.name })}</Badge>
      </div>
      <CardDescription>{t("body", { account, siteName: SITE.name })}</CardDescription>
      <Button variant="secondary" className="self-start" disabled>
        {t("claim")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("soon", { siteName: SITE.name })}</p>
    </Card>
  );
}

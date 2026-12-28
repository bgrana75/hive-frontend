"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { TextField } from "@/components/form/text-field";
import type { WalletPlan } from "@/components/wallet/use-wallet-action";
import { FormFrame, governancePlanOf, useRecipientCheck } from "@/components/wallet/wallet-forms";
import { witnessProxyOperation } from "@/domain/governance/governance-operation";
import { checkRecipient } from "@/domain/wallet/wallet-operation";

/**
 * "Set a witness proxy", inside the one wallet dialog: the proxy's name (the wallet's recipient
 * check: not empty, a valid name, not yourself, an existing account), then the review.
 */
export function ProxyForm({ account, onReview }: { account: string; onReview: (plan: WalletPlan) => void }) {
  const t = useTranslations("Governance.proxy");
  const fields = useTranslations("WalletActions.fields");
  const recipientProblem = useRecipientCheck();
  const [proxy, setProxy] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const recipient = checkRecipient(proxy, account, { allowSelf: false });
    if (recipient.error) return setError(fields(`recipientErrors.${recipient.error}`));
    setError(undefined);
    setBusy(true);
    const problem = await recipientProblem(recipient.name);
    setBusy(false);
    if (problem) return setError(fields(`recipientErrors.${problem}`));
    onReview(governancePlanOf(witnessProxyOperation(account, recipient.name)));
  };

  return (
    <FormFrame onSubmit={() => void submit()} busy={busy}>
      <p className="text-sm text-muted-foreground">{t("explain")}</p>
      <TextField
        label={t("field")}
        value={proxy}
        onChange={(event) => setProxy(event.target.value)}
        error={error}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={fields("toPlaceholder")}
      />
    </FormFrame>
  );
}

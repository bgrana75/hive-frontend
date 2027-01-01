import { getTranslations } from "next-intl/server";

import { RetryErrorState } from "@/components/ui/error-state";

/** Message namespaces that carry a data view's failure texts as `error.title` and `error.description`. */
export type UnavailableMessages = "Post" | "Profile" | "WalletPage" | "Governance.witnesses" | "Governance.proposals";

/**
 * The failure state for a data view whose read was refused now (an expected refusal, `refusable` in
 * src/domain/source/source.data.ts): the same notice as its error boundary, with "Try again", but
 * rendered instead of thrown, so nothing is logged as a render error.
 */
export async function UnavailableState({ messages }: { messages: UnavailableMessages }) {
  const t = await getTranslations(messages);
  return <RetryErrorState title={t("error.title")} description={t("error.description")} />;
}

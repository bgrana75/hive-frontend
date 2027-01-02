import { useTranslations } from "next-intl";

import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import type { AccountCommunity } from "@/domain/community/community";

import { CommunityRows } from "./community-row";

/** A profile's Communities tab body: the account's communities with its role in each, or the empty state. Server and browser alike. */
export function AccountCommunities({ account, communities }: { account: string; communities: readonly AccountCommunity[] }) {
  const t = useTranslations("Profile");
  if (communities.length === 0) {
    return (
      <div className="px-3 sm:px-0">
        <EmptyState title={t("communities.empty.title")} description={t("communities.empty.description", { name: account })} />
      </div>
    );
  }
  return (
    <Card flushOnPhone>
      <CardTitle>{t("communities.title", { count: communities.length })}</CardTitle>
      <CommunityRows communities={[...communities]} label={t("communities.label", { name: account })} />
    </Card>
  );
}

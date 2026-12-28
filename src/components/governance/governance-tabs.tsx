"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { LinkTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";

const TABS = ["witnesses", "proposals"] as const;
type GovernanceTab = (typeof TABS)[number];

/** Witnesses / Proposals: the two governance pages, current from the path (the language prefix is internal). */
export function GovernanceTabs() {
  const t = useTranslations("Governance.tabs");
  const pathname = usePathname();
  const current: GovernanceTab = pathname.endsWith(routes.proposals()) ? "proposals" : "witnesses";
  const tabs = TABS.map((value) => ({ value, href: value === "witnesses" ? routes.witnesses() : routes.proposals(), label: t(value) }));
  return <LinkTabs label={t("label")} tabs={tabs} current={current} />;
}

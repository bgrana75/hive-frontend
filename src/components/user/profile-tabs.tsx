"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { NavTab, NavTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import { PROFILE_TABS } from "@/domain/user/profile-tabs";

/**
 * A profile's tabs, each its own URL (`routes.userTab`): Posts, Snaps, Comments, Likes,
 * Communities, Governance, Wallet, as the bottom row of the profile's card (`ProfileCard` `tabs`; NavTabs
 * `bar`). The current one follows the address; on a followers / following list none is. On a
 * phone the row scrolls sideways and keeps the current tab in view.
 */
export function ProfileTabs({ account }: { account: string }) {
  const t = useTranslations("Profile");
  const pathname = usePathname();
  return (
    <NavTabs label={t("tabsLabel")} variant="bar">
      {PROFILE_TABS.map((tab) => {
        const href = routes.userTab(account, tab);
        return (
          <NavTab key={tab} href={href} variant="bar" active={decodeURIComponent(pathname) === href} scroll={false}>
            {t(`tabs.${tab}`)}
          </NavTab>
        );
      })}
    </NavTabs>
  );
}

/** The tab row's place while the account is read from the address: the same height, no tabs. */
export function ProfileTabsSkeleton() {
  return <div aria-hidden className="h-12" />;
}

"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { NavTab, NavTabs } from "@/components/ui/nav";
import { routes } from "@/config/routes";
import { PROFILE_TABS } from "@/domain/user/profile-tabs";

/**
 * A profile's tabs, each its own URL (`routes.userTab`): Posts, Snaps, Comments, Likes,
 * Communities, Wallet. The current one follows the address; on a followers / following list none
 * is. The Wallet tab only links to the wallet page.
 */
export function ProfileTabs({ account }: { account: string }) {
  const t = useTranslations("Profile");
  const pathname = usePathname();
  return (
    <div className="px-3 sm:px-0">
      <NavTabs label={t("tabsLabel")}>
        {PROFILE_TABS.map((tab) => {
          const href = routes.userTab(account, tab);
          return (
            <NavTab key={tab} href={href} active={decodeURIComponent(pathname) === href} scroll={false}>
              {t(`tabs.${tab}`)}
            </NavTab>
          );
        })}
      </NavTabs>
    </div>
  );
}

/** The tab bar's place while the account is read from the address: the same height, no tabs. */
export function ProfileTabsSkeleton() {
  return <div aria-hidden className="h-11" />;
}

"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

import { useSession } from "@/components/auth/session-provider";
import { JoinedCommunitiesNav } from "@/components/community/joined-communities";
import { AlertsBadge } from "@/components/notification/alerts-badge";
import { routes } from "@/config/routes";
import { PROFILE_SEGMENTS } from "@/domain/user/profile-tabs";
import { NavList, NavListGroup, NavListItem, NavPill, NavPills, TabBar, TabBarItem } from "@/components/ui/nav";

import { EXPLORE_ITEMS, FEED_ITEMS, personalItems, SECTION_ITEMS, TAB_ITEMS } from "./nav-items";
import { useNavPathname } from "./nav-location";

/**
 * The shell's navigation in its three shapes. Each `*View` renders for a pathname (null = none
 * active); the default exports read the current pathname. The shell renders the views as Suspense
 * fallbacks, because a route with dynamic params only knows its pathname at request time.
 */

export function SectionSwitchView({ pathname }: { pathname: string | null }) {
  const t = useTranslations("Shell");
  return (
    <NavPills label={t("sections.label")}>
      {SECTION_ITEMS.map((item) => (
        <NavPill
          key={item.label}
          href={item.href}
          active={pathname !== null && item.matches(pathname)}
          widerScreensOnly={item.widerScreensOnly}
          section={item.section}
          icon={item.icon}
        >
          {t(item.label)}
        </NavPill>
      ))}
    </NavPills>
  );
}

/**
 * The left navigation; `sort` is the page's `?sort=`, which tells the home feed's entries apart.
 * `account` (the session's) adds the reader's own group (their wallet).
 */
export function SideNavView({ pathname, sort = null, account = null }: { pathname: string | null; sort?: string | null; account?: string | null }) {
  const t = useTranslations("Shell");
  const personal = personalItems(account);
  const item = (entry: (typeof FEED_ITEMS)[number]) => (
    <NavListItem key={entry.label} href={entry.href} icon={entry.icon} active={pathname !== null && entry.matches(pathname, sort)}>
      {t(entry.label)}
    </NavListItem>
  );
  return (
    <NavList label={t("nav.label")}>
      <NavListGroup heading={t("nav.feeds")}>{FEED_ITEMS.map(item)}</NavListGroup>
      <NavListGroup heading={t("nav.explore")}>{EXPLORE_ITEMS.map(item)}</NavListGroup>
      {personal.length > 0 ? <NavListGroup heading={t("nav.you")}>{personal.map(item)}</NavListGroup> : null}
      <JoinedCommunitiesNav pathname={pathname} />
    </NavList>
  );
}

export function TabBarView({ pathname, account = null }: { pathname: string | null; account?: string | null }) {
  const t = useTranslations("Shell");
  return (
    <TabBar label={t("tabs.label")}>
      {tabItems(account, pathname).map((item) => (
        <TabBarItem
          key={item.label}
          href={item.href}
          icon={item.icon}
          active={pathname !== null && item.matches(pathname)}
          badge={item.label === "tabs.alerts" ? <AlertsBadge /> : undefined}
        >
          {t(item.label)}
        </TabBarItem>
      ))}
    </TabBar>
  );
}

export function SectionSwitch() {
  return <SectionSwitchView pathname={useNavPathname()} />;
}

export function SideNav() {
  const session = useSession();
  return <SideNavView pathname={useNavPathname()} sort={useSearchParams().get("sort")} account={session?.account ?? null} />;
}

/**
 * The phone tab bar (marks the page's section as the switch does, `useNavPathname`). "Profile" follows the session: the user's profile when logged in, the login
 * page (back to this page afterwards) when not.
 */
export function MobileTabBar() {
  const session = useSession();
  return <TabBarView pathname={useNavPathname()} account={session?.account ?? null} />;
}

function tabItems(account: string | null, pathname: string | null) {
  return TAB_ITEMS.map((item) => {
    if (item.label !== "tabs.profile") return item;
    if (account) {
      const href = routes.user(account);
      // The profile and every tab or list of it (`/@account/snaps`, `/@account/followers` …), not the account's posts.
      const sections = new Set(PROFILE_SEGMENTS.map((segment) => `${href}/${segment}`));
      return { ...item, href, matches: (path: string) => path === href || sections.has(path) };
    }
    return { ...item, href: routes.login(pathname ?? undefined) };
  });
}

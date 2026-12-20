"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { NavList, NavListGroup, NavListItem, NavPill, NavPills, TabBar, TabBarItem } from "@/components/ui/nav";

import { EXPLORE_ITEMS, FEED_ITEMS, SECTION_ITEMS, TAB_ITEMS } from "./nav-items";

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
        <NavPill key={item.label} href={item.href} active={pathname !== null && item.matches(pathname)}>
          {t(item.label)}
        </NavPill>
      ))}
    </NavPills>
  );
}

export function SideNavView({ pathname }: { pathname: string | null }) {
  const t = useTranslations("Shell");
  const item = (entry: (typeof FEED_ITEMS)[number]) => (
    <NavListItem key={entry.label} href={entry.href} icon={entry.icon} active={pathname !== null && entry.matches(pathname)}>
      {t(entry.label)}
    </NavListItem>
  );
  return (
    <NavList label={t("nav.label")}>
      <NavListGroup heading={t("nav.feeds")}>{FEED_ITEMS.map(item)}</NavListGroup>
      <NavListGroup heading={t("nav.explore")}>{EXPLORE_ITEMS.map(item)}</NavListGroup>
    </NavList>
  );
}

export function TabBarView({ pathname }: { pathname: string | null }) {
  const t = useTranslations("Shell");
  return (
    <TabBar label={t("tabs.label")}>
      {TAB_ITEMS.map((item) => (
        <TabBarItem key={item.label} href={item.href} icon={item.icon} active={pathname !== null && item.matches(pathname)}>
          {t(item.label)}
        </TabBarItem>
      ))}
    </TabBar>
  );
}

export function SectionSwitch() {
  return <SectionSwitchView pathname={usePathname()} />;
}

export function SideNav() {
  return <SideNavView pathname={usePathname()} />;
}

export function MobileTabBar() {
  return <TabBarView pathname={usePathname()} />;
}

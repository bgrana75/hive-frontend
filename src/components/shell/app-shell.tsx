import { useTranslations } from "next-intl";
import { Suspense, type ReactNode } from "react";

import { LegalLinks } from "@/components/legal/legal-links";
import { LanguageSelect } from "@/components/locale/language-select";
import { InstallBanner } from "@/components/pwa/install-app";
import { PullToRefresh } from "@/components/pwa/pull-to-refresh";

import { RouteChangeNote } from "./back-link";
import { NavigationProgress } from "./navigation-progress";
import { MobileTabBar, SideNav, SideNavView, TabBarView } from "./shell-nav";
import { TopBar } from "./top-bar";

/** The id of every page's <main>, the skip link's target. */
export const MAIN_ID = "main";

/**
 * The one app shell (docs/UI_DESIGN.md, approved desktop and phone layouts), responsive rather
 * than two apps: top bar; left navigation from `lg`; the page (PageLayout: main column and right
 * sidebar); the bottom tab bar below `lg`. Keyboard order follows the visual order, starting with
 * a skip link to the main column. NavigationProgress is the thin bar shown while a navigation is
 * slow to show its page.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations("Shell");
  return (
    <>
      <a
        href={`#${MAIN_ID}`}
        className="focus-ring sr-only z-50 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skipToContent")}
      </a>
      <Suspense fallback={null}>
        <RouteChangeNote />
      </Suspense>
      <NavigationProgress />
      <TopBar />
      {/* The installed app's pull to refresh (docs/PWA.md); nothing in a browser. */}
      <PullToRefresh />
      <div className="mx-auto flex w-full max-w-[1320px] flex-1 items-start gap-6 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-4 sm:pt-5 md:px-6 lg:pb-12">
        <div className="sticky top-21 -mx-1 hidden max-h-[calc(100dvh-6.25rem)] w-59 shrink-0 overflow-y-auto overscroll-contain px-1 pb-4 [scrollbar-width:thin] lg:block">
          <Suspense fallback={<SideNavView pathname={null} />}>
            <SideNav />
          </Suspense>
          {/* The language, reachable logged out (on phones: the login page). It reads the URL. */}
          <div className="mt-6 px-3">
            <Suspense fallback={null}>
              <LanguageSelect />
            </Suspense>
          </div>
          {/* Privacy notice and terms (on phones: the login page and Settings link to them). */}
          <div className="mt-4 px-3">
            <LegalLinks />
          </div>
        </div>
        <div className="flex min-w-0 flex-1 items-start gap-6">{children}</div>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 lg:hidden">
        {/* "Install HiveBR", once, on phones after some engagement (docs/PWA.md §4); sits on the tab bar. */}
        <InstallBanner />
        <Suspense fallback={<TabBarView pathname={null} />}>
          <MobileTabBar />
        </Suspense>
      </div>
    </>
  );
}

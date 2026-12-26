import Link from "next/link";
import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { Logo } from "@/components/brand/logo";
import { AccountMenu } from "@/components/auth/account-menu";
import { AlertsButton } from "@/components/notification/alerts-badge";
import { CreatePostButton } from "@/components/post/create-post-button";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { SearchCombobox } from "@/components/search/search-combobox";
import { SearchSheetButton } from "@/components/search/search-sheet";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";

import { SectionSwitch, SectionSwitchView } from "./shell-nav";

/**
 * The top bar. From `md` up: the logo (mark and wordmark; the mark alone on phones), Posts / Snaps switch, search with suggestions
 * (SearchCombobox), Create post, theme, and the account corner (Log in, or the user's avatar menu);
 * from `lg`, for a logged-in user, the notifications bell with the unread count.
 * On phones (approved mobile layout): site name, the switch, a search button (opening the search
 * sheet) and the theme toggle; creating and the account live in the bottom tab bar.
 */
export function TopBar() {
  const t = useTranslations("Shell");
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-2 px-3 md:h-16 md:gap-4 md:px-6">
        <Link
          href={routes.home()}
          aria-label={t("home", { siteName: SITE.name })}
          className="focus-ring shrink-0 rounded-md whitespace-nowrap"
        >
          <Logo markOnlyOnPhone />
        </Link>
        <div className="flex flex-1 justify-center md:flex-none">
          <Suspense fallback={<SectionSwitchView pathname={null} />}>
            <SectionSwitch />
          </Suspense>
        </div>
        <div className="hidden max-w-140 flex-1 md:block">
          <SearchCombobox />
        </div>
        <div className="flex shrink-0 items-center gap-1 md:ml-auto md:gap-2">
          <span className="md:hidden">
            <SearchSheetButton />
          </span>
          <span className="max-md:hidden">
            <CreatePostButton />
          </span>
          {/* From lg, where the phone tab bar (with its Alerts tab) is hidden. */}
          <AlertsButton className="max-lg:hidden" />
          <ThemeToggle />
          <span className="flex max-md:hidden">
            <AccountMenu />
          </span>
        </div>
      </div>
    </header>
  );
}

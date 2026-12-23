import Form from "next/form";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Suspense } from "react";

import { AccountMenu } from "@/components/auth/account-menu";
import { AlertsButton } from "@/components/notification/alerts-badge";
import { CreatePostButton } from "@/components/post/create-post-button";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { SearchIcon } from "@/components/ui/icons";
import { SearchBox } from "@/components/ui/search-box";
import { routes } from "@/config/routes";
import { SITE } from "@/config/site";

import { SectionSwitch, SectionSwitchView } from "./shell-nav";

/**
 * The top bar. From `md` up: site name, Posts / Snaps switch, search, Create post, theme, and the
 * account corner (Log in, or the user's avatar menu); from `lg`, for a logged-in user, the
 * notifications bell with the unread count.
 * On phones (approved mobile layout): site name, the switch, a search button and the theme toggle;
 * creating and the account live in the bottom tab bar.
 */
export function TopBar() {
  const t = useTranslations("Shell");
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card">
      <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-2 px-3 md:h-16 md:gap-4 md:px-6">
        <Link
          href={routes.home()}
          aria-label={t("home", { siteName: SITE.name })}
          className="focus-ring shrink-0 rounded-sm text-base font-bold whitespace-nowrap md:text-lg"
        >
          {SITE.name}
        </Link>
        <div className="flex flex-1 justify-center md:flex-none">
          <Suspense fallback={<SectionSwitchView pathname={null} />}>
            <SectionSwitch />
          </Suspense>
        </div>
        <Form action={routes.search()} role="search" className="hidden max-w-140 flex-1 md:block">
          <SearchBox name="q" label={t("search.label")} placeholder={t("search.placeholder")} />
        </Form>
        <div className="flex shrink-0 items-center gap-1 md:ml-auto md:gap-2">
          <span className="md:hidden">
            <Button variant="ghost" size="icon" label={t("search.open")} nativeButton={false} render={<Link href={routes.search()} />}>
              <SearchIcon />
            </Button>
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

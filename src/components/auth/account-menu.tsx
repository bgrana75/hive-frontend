"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { THEMES } from "@/components/theme/theme";
import { useTheme } from "@/components/theme/use-theme";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AllDevicesIcon, EditIcon, LogOutIcon, ProfileIcon, RecentlySeenIcon, SaveIcon, SettingsIcon, WalletPageIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user/user-avatar";
import { ManaBars, ManaSummary, ManaTooltipText, useManaLevels, type ManaLevels } from "@/components/vote/mana-bars";
import { useViewerMana } from "@/components/vote/use-viewer-mana";
import { routes } from "@/config/routes";
import type { UserRef } from "@/domain/user/user";

import { useLoginDialog } from "./login-dialog";
import { useLogout } from "./use-logout";
import { useViewer } from "./session-provider";

/**
 * The account corner of the top bar: "Log in" (opens the login dialog) when logged out, "Finish
 * signing in" (the Google steps) after a Google sign-in without a linked Hive account, the user's
 * avatar with a menu (profile, wallet, saved posts, recently seen posts, drafts, settings, theme, log out, log out everywhere) when logged in, and a
 * neutral placeholder while the session is still on its way (so neither flashes).
 *
 * Logged in, two hairline bars hang under the avatar (voting power, Resource Credits; `ManaBars`,
 * read by `useViewerMana`): outside the button's box, so neither the header nor the 40px target
 * changes. Hovering or focusing the avatar shows their exact values in a tooltip, and the menu
 * opens with them (`ManaSummary`) for touch screens. Without data, none of it renders.
 */
export function AccountMenu() {
  const t = useTranslations("Account");
  const shell = useTranslations("Shell");
  const theme = useTranslations("Theme");
  const viewer = useViewer();
  const session = viewer?.session;
  const openLogin = useLoginDialog();
  const logOut = useLogout();
  const { theme: current, setTheme } = useTheme();
  const levels = useManaLevels(useViewerMana(session?.account ?? null));

  if (viewer === undefined) return <Skeleton className="size-10 rounded-full" />;
  if (!session) {
    return (
      <Button variant="secondary" onClick={() => openLogin()}>
        {viewer.google ? t("finishSignIn") : shell("logIn")}
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <Tooltip disabled={!levels}>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" className="relative" label={t("menu", { name: session.account })} />}
              data-slot="account-menu-trigger"
            />
          }
        >
          <AccountAvatar user={session.user} levels={levels} />
        </TooltipTrigger>
        {levels ? (
          <TooltipContent side="bottom">
            <ManaTooltipText levels={levels} />
          </TooltipContent>
        ) : null}
      </Tooltip>
      <DropdownMenuContent align="end">
        {levels ? (
          <>
            <ManaSummary levels={levels} />
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuGroup label={t("signedInAs", { name: session.account })}>
          <DropdownMenuItem render={<Link href={session.user.profileUrl} />}>
            <ProfileIcon aria-hidden />
            {t("profile")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={routes.userWallet(session.account)} />}>
            <WalletPageIcon aria-hidden />
            {shell("nav.wallet")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={routes.saved()} />}>
            <SaveIcon aria-hidden />
            {t("saved")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={routes.recentlySeen()} />}>
            <RecentlySeenIcon aria-hidden />
            {t("recentlySeen")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={routes.drafts()} />}>
            <EditIcon aria-hidden />
            {t("drafts")}
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={routes.settings()} />}>
            <SettingsIcon aria-hidden />
            {t("settings")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup label={theme("label")}>
          {THEMES.map((name) => (
            <DropdownMenuCheckboxItem key={name} checked={(current ?? "night") === name} onCheckedChange={() => setTheme(name)}>
              {theme(name)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void logOut()}>
          <LogOutIcon aria-hidden />
          {t("logOut")}
        </DropdownMenuItem>
        <DropdownMenuItem destructive onClick={() => void logOut("everywhere")}>
          <AllDevicesIcon aria-hidden />
          {t("logOutEverywhere")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What the account button holds: the viewer's avatar and, when known, their resource bars hanging under it (the button must be `relative`). Exported for /dev/ui. */
export function AccountAvatar({ user, levels }: { user: UserRef; levels: ManaLevels | null }) {
  return (
    <>
      <UserAvatar user={user} size="sm" decorative />
      {levels ? <ManaBars levels={levels} /> : null}
    </>
  );
}

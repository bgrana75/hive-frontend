"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, type MouseEvent } from "react";

import { goBackWithinSite, noteRouteChange, placeNewPage } from "@/components/list/history-entry";
import { Button } from "@/components/ui/button";
import { ChevronLeftIcon } from "@/components/ui/icons";

/**
 * The back arrow of a content page (post, snap, a reply's permalink). Pressed, it goes back in the
 * tab's history when the page before is a page of this site, so the list the reader came from comes
 * back as they left it (`useRememberedState`); otherwise (opened from a shared link, in a new tab,
 * after a reload with no earlier page of ours) it goes to `parent`, a path from `routes`: the
 * post's community or the home feed, the Snaps timeline, the reply's root. It never leaves the site.
 * It is a real link to `parent`, so it works without JavaScript and opens `parent` in a new tab.
 *
 * Phones show the arrow alone (the approved phone header: arrow, community, Join), with "Back" as its
 * name; wider screens show "Back" beside it, above the title. Not the parent's name: most of the
 * time the arrow returns to wherever the reader was (a profile, search, notifications), not the
 * community.
 */
export function BackLink({ parent }: { parent: string }) {
  const t = useTranslations("Shell");
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    // A new tab or window (modifier keys, middle button) opens the parent as a normal link.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (goBackWithinSite(() => router.back())) event.preventDefault();
  };
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        label={t("back")}
        className="sm:hidden"
        nativeButton={false}
        render={<Link href={parent} onClick={onClick} />}
      >
        <ChevronLeftIcon />
      </Button>
      <Button variant="ghost" size="sm" className="max-sm:hidden" nativeButton={false} render={<Link href={parent} onClick={onClick} />}>
        <ChevronLeftIcon aria-hidden />
        {t("back")}
      </Button>
    </>
  );
}

/**
 * Mounted once by the app shell: tells the history helpers about each client navigation, so that
 * without the Navigation API the back arrow still knows when the previous entry is one of ours,
 * and a new page opens at its top.
 */
export function RouteChangeNote() {
  const pathname = usePathname();
  // A new page starts at the top (`placeNewPage`), in the commit that shows it.
  useLayoutEffect(() => {
    placeNewPage();
  }, [pathname]);
  useEffect(() => {
    noteRouteChange(window.location.pathname + window.location.search);
  }, [pathname]);
  return null;
}

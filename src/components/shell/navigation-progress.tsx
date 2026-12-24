"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense, useEffect, useState } from "react";

import { usePendingNavigations } from "@/components/ui/link-pending";
import { settleNavigations } from "@/lib/pending-navigation";

/** Screen readers hear "Loading" only for a navigation still pending after this long. */
const ANNOUNCE_AFTER_MS = 1_000;

/**
 * The shell's last-resort signal that a navigation is under way (CLAUDE.md §5): a thin bar along the
 * top of the window while any pressed link or pushed URL has not shown its page yet (the pending
 * store fed by LinkPending and useNavigate). It appears only after 150 ms (`nav-progress` in
 * globals.css), so instant navigations, the usual case with prefetched shells, never flash it.
 * A change of URL settles every pending entry (the page is shown).
 */
export function NavigationProgress() {
  const t = useTranslations("UI");
  const pending = usePendingNavigations().length > 0;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), ANNOUNCE_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [pending]);
  return (
    <>
      <Suspense fallback={null}>
        <SettleOnUrlChange />
      </Suspense>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5">
        {pending ? <NavProgressBar /> : null}
      </div>
      <span role="status" className="sr-only">
        {pending && slow ? t("loading") : null}
      </span>
    </>
  );
}

/** The bar itself: grows while it is mounted, shown after 150 ms (also on /dev/ui). */
export function NavProgressBar() {
  return <div data-slot="nav-progress" data-pending="" className="nav-progress h-full bg-primary" />;
}

function SettleOnUrlChange() {
  const url = `${usePathname()}?${useSearchParams().toString()}`;
  useEffect(() => settleNavigations(), [url]);
  return null;
}

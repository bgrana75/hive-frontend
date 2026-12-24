"use client";

import { useLinkStatus } from "next/link";
import { useEffect, useSyncExternalStore } from "react";

import { beginNavigation, noPendingNavigations, pendingNavigations, subscribePendingNavigations } from "@/lib/pending-navigation";

/**
 * Inside a shared link (src/components/ui/nav.tsx): marks the link pressed until its page is shown
 * (`useLinkStatus`), so the link styles itself with `has-[[data-pending]]:` at once, and reports the
 * navigation to the shell (`usePendingNavigations`: the progress bar, QueryBoundary). Renders a
 * hidden marker only.
 */
export function LinkPending({ href }: { href: string | null }) {
  const { pending } = useLinkStatus();
  useEffect(() => (pending && href !== null ? beginNavigation(href) : undefined), [pending, href]);
  return <span data-slot="link-pending" data-pending={pending ? "" : undefined} hidden />;
}

/** The hrefs being navigated to right now (pressed links and pushed URLs), oldest first. */
export function usePendingNavigations(): readonly string[] {
  return useSyncExternalStore(subscribePendingNavigations, pendingNavigations, noPendingNavigations);
}

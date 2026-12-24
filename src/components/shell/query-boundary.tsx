"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";

import { usePendingNavigations } from "@/components/ui/link-pending";

type Props = {
  /** The query parameters that choose what is inside (a feed's `sort`, a timeline's filters). */
  params: readonly string[];
  /** The skeleton of what is inside. */
  fallback: ReactNode;
  children: ReactNode;
};

/**
 * A Suspense boundary for the part of a page its query chooses (CLAUDE.md §5 "every navigation
 * responds at once"). Next.js keeps a page mounted when only its query changes, and React then holds
 * the old content on screen until the new one is ready; this boundary starts over instead, so a new
 * sort or filter shows `fallback` the moment the URL changes and streams in behind it. While a
 * navigation to this page with other `params` is pending (a pressed tab, a pushed filter: the shell's
 * pending store) it shows `fallback` already, keeping the old content mounted underneath.
 *
 * Only `params` count, so an unrelated query change keeps the content. While the page is kept hidden
 * after leaving it (React Activity, for back / forward), the URL is another page's and the boundary
 * stays as it was, so going back restores the list without a skeleton.
 */
export function QueryBoundary({ params, fallback, children }: Props) {
  return (
    <Suspense fallback={fallback}>
      <KeyedBoundary params={params} fallback={fallback}>
        {children}
      </KeyedBoundary>
    </Suspense>
  );
}

function KeyedBoundary({ params, fallback, children }: Props) {
  const pathname = usePathname();
  const live = queryKey(useSearchParams(), params);
  const [own] = useState(pathname);
  const [key, setKey] = useState(live);
  // Follow the URL only while it is this page's (derived state: React re-renders at once).
  if (pathname === own && live !== key) setKey(live);
  const switching = usePendingNavigations().some((href) => {
    const url = new URL(href, "http://local.invalid");
    return url.pathname === own && queryKey(url.searchParams, params) !== key;
  });
  return (
    <>
      <div className={switching ? "hidden" : "contents"}>
        <Suspense key={key} fallback={fallback}>
          {children}
        </Suspense>
      </div>
      {switching ? fallback : null}
    </>
  );
}

function queryKey(search: URLSearchParams, params: readonly string[]): string {
  return params.map((name) => search.get(name) ?? "").join("\u0000");
}

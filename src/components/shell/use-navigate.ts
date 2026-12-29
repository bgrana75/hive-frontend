"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";

import { keepScrollFor } from "@/components/list/history-entry";
import { beginNavigation } from "@/lib/pending-navigation";

type NavigateOptions = {
  /** Replace the history entry instead of adding one (after logging in). */
  replace?: boolean;
  /** Keep the scroll position (a filter or sort changing the list under it). */
  scroll?: boolean;
  /** Runs in the navigation's transition: set `useOptimistic` state here so the control shows the choice at once. */
  optimistic?: () => void;
};

/**
 * `router.push` (or `replace`) for a control that is not a link (a select, a picker, a form that
 * goes somewhere when it is done): the navigation runs in a
 * transition (`pending` until the new page is shown) and is reported to the shell's pending store,
 * so the progress bar runs and a QueryBoundary of this page shows its skeleton at once (CLAUDE.md
 * §5 "every navigation responds at once"). Links get the same from `LinkPending`. The entry ends
 * when the transition does, or when the URL changes (NavigationProgress), even if the control is
 * gone by then (a search sheet that closes on submit).
 */
export function useNavigate(): { navigate: (href: string, options?: NavigateOptions) => void; pending: boolean } {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const end = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (pending) return;
    end.current?.();
    end.current = null;
  }, [pending]);

  const navigate = useCallback(
    (href: string, { replace = false, scroll = true, optimistic }: NavigateOptions = {}) => {
      end.current?.();
      end.current = beginNavigation(href);
      if (!scroll) keepScrollFor(href);
      startTransition(() => {
        optimistic?.();
        if (replace) router.replace(href, { scroll });
        else router.push(href, { scroll });
      });
    },
    [router],
  );
  return { navigate, pending };
}

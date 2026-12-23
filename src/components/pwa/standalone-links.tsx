"use client";

import { useEffect } from "react";

import { isStandalone } from "./install-store";
import { externalLinkTarget } from "./standalone-links-rule";

/**
 * In the installed app only (docs/PWA.md §5): a link to another site (another front-end, 3Speak, a
 * block explorer, a wallet's page) opens in the system browser instead of inside the app window,
 * where iOS would show it with no way back. Same-site links, links that already open a new tab,
 * downloads and modified clicks are left alone. One listener for the whole document, so every link,
 * including those inside rendered post bodies, is covered without changing them.
 */
export function StandaloneLinks() {
  useEffect(() => {
    if (!isStandalone()) return;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const url = externalLinkTarget(anchor.href, anchor.target, anchor.hasAttribute("download"), window.location.origin);
      if (!url) return;
      event.preventDefault();
      window.open(url, "_blank", "noopener,noreferrer");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}

"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { SITE } from "@/config/site";

/**
 * Sets the tab's title from the browser, in the site's title template (as `siteMetadata` writes it
 * on the server): for a view whose subject only the browser knows (the shells, docs/HAFSQL_NOTES.md
 * §20). Null leaves the title alone.
 */
export function useDocumentTitle(title: string | null): void {
  const t = useTranslations("Metadata");
  const full = title === null ? null : t("titleTemplate", { siteName: SITE.name }).replace("%s", title);
  useEffect(() => {
    if (full !== null) document.title = full;
  }, [full]);
}

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { MAIN_ID } from "./app-shell";

/**
 * Every page's columns inside the shell: the main column (max 760px, as the mock-up) and an
 * optional right sidebar from `xl` up. Renders the <main> landmark the skip link targets.
 * `widensForSplit` (a page without a sidebar that holds a composer): while the composer shows its
 * text and preview side by side, the main column takes the sidebar's width too (1104px).
 */
export function PageLayout({ children, aside, widensForSplit = false }: { children: ReactNode; aside?: ReactNode; widensForSplit?: boolean }) {
  const t = useTranslations("Sidebar");
  return (
    <>
      <main id={MAIN_ID} tabIndex={-1} className={`flex min-w-0 flex-1 flex-col gap-3.5 outline-none xl:max-w-190 ${widensForSplit ? "xl:has-[[data-layout=split]]:max-w-276" : ""}`}>
        {children}
      </main>
      {aside ? (
        <aside aria-label={t("label")} className="sticky top-21 hidden w-80 shrink-0 flex-col gap-4 xl:flex">
          {aside}
        </aside>
      ) : null}
    </>
  );
}

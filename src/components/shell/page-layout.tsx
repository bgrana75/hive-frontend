import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { Section } from "@/components/ui/nav";

import { MAIN_ID } from "./app-shell";
import { NavSection } from "./nav-location";

/**
 * Every page's columns inside the shell: the main column (max 760px, as the mock-up) and an
 * optional right sidebar from `xl` up. Renders the <main> landmark the skip link targets.
 * `widensForSplit` (a page without a sidebar that holds a composer): while the composer shows its
 * text and preview side by side, the main column takes the sidebar's width too (1104px). `wide` (a
 * page without a sidebar whose content is sized by the screen's height: Shorts): always that width.
 * `section`: the page belongs to Snaps or Videos (Posts is the default): its accent (`--section`) for
 * the section's own tab rows (globals.css `data-section`), and the shell's navigation marks it
 * (`NavSection`; a page whose section only its data says renders `NavSection` itself).
 */
export function PageLayout({
  children,
  aside,
  widensForSplit = false,
  wide = false,
  section,
}: {
  children: ReactNode;
  aside?: ReactNode;
  widensForSplit?: boolean;
  wide?: boolean;
  section?: Section;
}) {
  const t = useTranslations("Sidebar");
  const width = wide ? "xl:max-w-276" : `xl:max-w-190 ${widensForSplit ? "xl:has-[[data-layout=split]]:max-w-276" : ""}`;
  return (
    <>
      {section ? <NavSection section={section} /> : null}
      <main id={MAIN_ID} tabIndex={-1} data-section={section} className={`flex min-w-0 flex-1 flex-col gap-3.5 outline-none ${width}`}>
        {children}
      </main>
      {aside ? (
        <aside aria-label={t("label")} data-section={section} className="sticky top-21 hidden w-80 shrink-0 flex-col gap-4 xl:flex">
          {aside}
        </aside>
      ) : null}
    </>
  );
}

export { PageTitle } from "./page-title";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { MAIN_ID } from "./app-shell";

/**
 * Every page's columns inside the shell: the main column (max 760px, as the mock-up) and an
 * optional right sidebar from `xl` up. Renders the <main> landmark the skip link targets.
 * `widensForSplit` (a page without a sidebar that holds a composer): while the composer shows its
 * text and preview side by side, the main column takes the sidebar's width too (1104px). `wide` (a
 * page without a sidebar whose content is sized by the screen's height: Shorts): always that width.
 */
export function PageLayout({
  children,
  aside,
  widensForSplit = false,
  wide = false,
}: {
  children: ReactNode;
  aside?: ReactNode;
  widensForSplit?: boolean;
  wide?: boolean;
}) {
  const t = useTranslations("Sidebar");
  const width = wide ? "xl:max-w-276" : `xl:max-w-190 ${widensForSplit ? "xl:has-[[data-layout=split]]:max-w-276" : ""}`;
  return (
    <>
      <main id={MAIN_ID} tabIndex={-1} className={`flex min-w-0 flex-1 flex-col gap-3.5 outline-none ${width}`}>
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

/** A page's own heading (the <h1>): 22px, 26px from `sm`; long words wrap. Placement comes from the parent. */
export function PageTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h1 id={id} className="text-[22px] leading-tight font-bold [overflow-wrap:anywhere] sm:text-[26px]">
      {children}
    </h1>
  );
}

import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { Suspense } from "react";

import { AppDocument, AppProviders, siteMetadata, siteViewport } from "@/components/shell/app-document";
import { AppShell } from "@/components/shell/app-shell";
import { MissingPage, missingMetadata } from "@/components/shell/missing-page";
import { missingKindOfRequest } from "@/domain/existence/missing-request.data";
import { langScript } from "@/components/shell/document-scripts";
import { InlineScript } from "@/components/theme/inline-script";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/locales";

import "./globals.css";

export const viewport = siteViewport;

export async function generateMetadata(): Promise<Metadata> {
  const missing = await missingMetadata(await missingKindOfRequest());
  return { ...(await siteMetadata(typeof missing.title === "string" ? missing.title : undefined)), robots: { index: false } };
}

/**
 * Every URL no route takes, with a 404 status (Next.js `globalNotFound`: the root layout is the
 * dynamic `[locale]` segment, so no layout can compose this page). The proxy also sends unknown
 * posts, accounts, communities and topics here (`/<locale>/_missing`, src/domain/existence),
 * naming the kind in a request header, so they get their own notice with a real 404.
 *
 * There is no locale segment here: the page is in the reader's language from the request (the
 * proxy's locale header, else the cookie or Accept-Language; src/i18n/request.ts), so all of it
 * streams in behind one boundary; `lang` on its wrapper names that language, and a one-line script
 * streamed with it sets `<html lang>` (the document's shell is prerendered in English: reading the
 * request outside the boundary would make the build fail).
 */
export default function GlobalNotFound() {
  return (
    <AppDocument lang={DEFAULT_LOCALE}>
      <Suspense fallback={null}>
        <RequestedMissingPage />
      </Suspense>
    </AppDocument>
  );
}

async function RequestedMissingPage() {
  const [requested, kind] = await Promise.all([getLocale(), missingKindOfRequest()]);
  const locale = isLocale(requested) ? requested : DEFAULT_LOCALE;
  return (
    <div lang={locale} className="contents">
      <InlineScript html={langScript(locale)} />
      <AppProviders>
        <AppShell>
          <MissingPage kind={kind} />
        </AppShell>
      </AppProviders>
    </div>
  );
}

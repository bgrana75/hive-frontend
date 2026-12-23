import { AppDocument, AppProviders, siteMetadata, siteViewport } from "@/components/shell/app-document";
import { DEFAULT_LOCALE, isLocale, LOCALES } from "@/i18n/locales";

import "../globals.css";

export const generateMetadata = () => siteMetadata();

export const viewport = siteViewport;

/**
 * Every language gets its own prerendered shells: the root segment is the locale (docs/I18N.md §2).
 * The proxy rewrites public URLs to `/<locale>/…`; English also works without it (next.config.ts).
 */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export default async function RootLayout({ children, params }: LayoutProps<"/[locale]">) {
  const segment = (await params).locale;
  return (
    <AppDocument lang={isLocale(segment) ? segment : DEFAULT_LOCALE}>
      <AppProviders>{children}</AppProviders>
    </AppDocument>
  );
}

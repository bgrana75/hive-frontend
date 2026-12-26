import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { LoginDialogProvider } from "@/components/auth/login-dialog";
import { SessionProvider } from "@/components/auth/session-provider";
import { PostingProvider } from "@/components/content/posting-provider";
import { LikeStoreProvider } from "@/components/like/like-provider";
import { LocaleSync } from "@/components/locale/locale-sync";
import { InlineScript } from "@/components/theme/inline-script";
import { DEFAULT_THEME } from "@/components/theme/theme";
import { ThemeScript } from "@/components/theme/theme-script";
import { ThemeSync } from "@/components/theme/theme-sync";
import { PostViewSync } from "@/components/post/post-view-switch";
import { postViewScript } from "@/components/post/post-view";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WalletActionsProvider } from "@/components/wallet/wallet-actions-provider";
import { WalletApproval } from "@/components/wallet/wallet-approval";
import { INSTALL_CAPTURE_SCRIPT } from "@/components/pwa/install-state";
import { ServiceWorkerRegistrar } from "@/components/pwa/service-worker-registrar";
import { StandaloneLinks } from "@/components/pwa/standalone-links";
import { env } from "@/config/env";
import { SITE } from "@/config/site";
import { getViewerForClient } from "@/domain/session/session.data";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/locales";
import { appleIconUrl } from "@/components/brand/app-icons";
import { manifestUrl } from "@/lib/pwa/manifest";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext"],
});

/**
 * The display face, for titles and headings only (`font-display` in globals.css): Bricolage
 * Grotesque, self-hosted by Next. Two weights: 600 for post and page titles, 800 for the wordmark.
 * Latin-ext with Latin for Portuguese and Spanish (ã, ç, ñ, ¿ are in the Latin file). `swap` with
 * Next's size-adjusted fallback, so titles do not move when the face arrives.
 */
const display = Bricolage_Grotesque({
  variable: "--font-display-face",
  subsets: ["latin", "latin-ext"],
  weight: ["600", "800"],
  display: "swap",
});

/**
 * Site-wide <title> and description, from the messages file and the site name, in the request's
 * language. Pages set only their own title; the template adds the site name. Indexing is decided
 * per page and by the switch `SEARCH_INDEXING_ENABLED` (the proxy's header, docs/SEO.md). `title`: a page that
 * has no layout above it (the global not-found page) passes its own, and gets it in the template.
 */
export async function siteMetadata(title?: string): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  const template = t("titleTemplate", { siteName: SITE.name });
  return {
    metadataBase: new URL(SITE.url),
    title: title === undefined ? { default: t("title", { siteName: SITE.name }), template } : { absolute: template.replace("%s", title) },
    description: t("description"),
    applicationName: SITE.name,
  };
}

/**
 * The viewport of every page: `viewport-fit=cover` lets the page reach under the notch and the home
 * indicator, and the fixed bars pad themselves with `env(safe-area-inset-*)` (TopBar, TabBar). No
 * `maximum-scale`: pinch zoom stays; text fields are 16px on phones so iOS does not zoom on focus.
 */
export const siteViewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/**
 * What makes the page installable (docs/PWA.md §2), written into <head> here rather than through
 * metadata: Next streams a dynamic page's metadata into <body>, where Chrome does not look for the
 * manifest and iOS not for its home screen tags. The manifest is the page's language's. On iOS: the
 * home screen title and icon, and a status bar that stays readable in both themes ("default": dark
 * text on a light bar; "black-translucent" would put white clock text over the Light top bar).
 * `mobile-web-app-capable` is the standard name, Apple's the one iOS before 17 reads. Hive amounts
 * are not phone numbers (format-detection).
 */
function InstallableHead({ lang }: { lang: string }) {
  return (
    <>
      <link rel="manifest" href={manifestUrl(isLocale(lang) ? lang : DEFAULT_LOCALE)} />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content={SITE.name} />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <meta name="format-detection" content="telephone=no" />
      <link rel="apple-touch-icon" href={appleIconUrl()} />
    </>
  );
}

/**
 * The one HTML document: <html> in `lang`, the pre-paint theme script, the font. The root layout
 * (`src/app/[locale]/layout.tsx`) and the global not-found page (`src/app/global-not-found.tsx`)
 * both render it; the global stylesheet is imported by each of them.
 */
export function AppDocument({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    // The head script sets data-theme from the stored choice before the first paint, so React must
    // accept the attribute differing from the server's default (Next.js "Preventing flash" guide).
    <html lang={lang} data-theme={DEFAULT_THEME} className={`${inter.variable} ${display.variable} h-full antialiased`} suppressHydrationWarning>
      {/* The App Router document's own <head> (next/head is for the Pages Router). */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <ThemeScript />
        {/* The posts feed's remembered view (Card / Compact), before the first paint like the theme. */}
        <InlineScript html={postViewScript()} />
        <InlineScript html={INSTALL_CAPTURE_SCRIPT} />
        <InstallableHead lang={lang} />
      </head>
      <body className="flex min-h-full flex-col pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
        {children}
        {/* Built into the static shell: production builds with the kill switch on register /sw.js. */}
        <ServiceWorkerRegistrar enabled={env.NODE_ENV === "production" && env.SERVICE_WORKER_ENABLED} />
        <StandaloneLinks />
      </body>
    </html>
  );
}

/**
 * Every provider a page needs, in the request's language (next-intl's request config,
 * src/i18n/request.ts): messages, tooltips, theme, session, login dialog, likes, posting, wallet
 * actions, the saved-language sync, toasts.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider>
      <TooltipProvider>
        <ThemeSync />
        <PostViewSync />
        {/* The viewer (session, Google sign-in) is passed as a promise and never awaited here, so
            every page keeps its static shell; it resolves in the stream (SessionProvider). */}
        <SessionProvider viewerPromise={getViewerForClient()}>
          <LoginDialogProvider>
            <LikeStoreProvider>
              <PostingProvider>
                <WalletActionsProvider>{children}</WalletActionsProvider>
                <LocaleSync />
              </PostingProvider>
            </LikeStoreProvider>
          </LoginDialogProvider>
          <WalletApproval />
        </SessionProvider>
        <Toaster />
      </TooltipProvider>
    </NextIntlClientProvider>
  );
}

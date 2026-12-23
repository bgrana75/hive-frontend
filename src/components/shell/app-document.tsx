import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { LoginDialogProvider } from "@/components/auth/login-dialog";
import { SessionProvider } from "@/components/auth/session-provider";
import { PostingProvider } from "@/components/content/posting-provider";
import { LikeStoreProvider } from "@/components/like/like-provider";
import { LocaleSync } from "@/components/locale/locale-sync";
import { DEFAULT_THEME } from "@/components/theme/theme";
import { ThemeScript } from "@/components/theme/theme-script";
import { ThemeSync } from "@/components/theme/theme-sync";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WalletActionsProvider } from "@/components/wallet/wallet-actions-provider";
import { WalletApproval } from "@/components/wallet/wallet-approval";
import { SITE } from "@/config/site";
import { getViewerForClient } from "@/domain/session/session.data";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext"],
});

/**
 * Site-wide <title> and description, from the messages file and the site name, in the request's
 * language. Pages set only their own title; the template adds the site name. Indexing is left on:
 * the web server sends the not-to-index header until launch (CLAUDE.md §10). `title`: a page that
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
 * The one HTML document: <html> in `lang`, the pre-paint theme script, the font. The root layout
 * (`src/app/[locale]/layout.tsx`) and the global not-found page (`src/app/global-not-found.tsx`)
 * both render it; the global stylesheet is imported by each of them.
 */
export function AppDocument({ lang, children }: { lang: string; children: ReactNode }) {
  return (
    // The head script sets data-theme from the stored choice before the first paint, so React must
    // accept the attribute differing from the server's default (Next.js "Preventing flash" guide).
    <html lang={lang} data-theme={DEFAULT_THEME} className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      {/* The App Router document's own <head> (next/head is for the Pages Router). */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <ThemeScript />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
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

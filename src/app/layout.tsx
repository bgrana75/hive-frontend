import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";

import { LoginDialogProvider } from "@/components/auth/login-dialog";
import { SessionProvider } from "@/components/auth/session-provider";
import { PostingProvider } from "@/components/content/posting-provider";
import { LikeStoreProvider } from "@/components/like/like-provider";
import { DEFAULT_THEME } from "@/components/theme/theme";
import { ThemeScript } from "@/components/theme/theme-script";
import { ThemeSync } from "@/components/theme/theme-sync";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WalletActionsProvider } from "@/components/wallet/wallet-actions-provider";
import { WalletApproval } from "@/components/wallet/wallet-approval";
import { SITE } from "@/config/site";
import { getViewerForClient } from "@/domain/session/session.data";

import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext"],
});

/**
 * Site-wide <title> and description, from the messages file and the site name. Pages set only
 * their own title; the template adds the site name. Indexing is left on: the web server sends the
 * not-to-index header until launch (CLAUDE.md §10).
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");

  return {
    metadataBase: new URL(SITE.url),
    title: {
      default: t("title", { siteName: SITE.name }),
      template: t("titleTemplate", { siteName: SITE.name }),
    },
    description: t("description"),
    applicationName: SITE.name,
  };
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The head script sets data-theme from the stored choice before the first paint, so React must
    // accept the attribute differing from the server's default (Next.js "Preventing flash" guide).
    <html
      lang={SITE.defaultLocale}
      data-theme={DEFAULT_THEME}
      className={`${inter.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
      </head>
      <body className="flex min-h-full flex-col">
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
                  </PostingProvider>
                </LikeStoreProvider>
              </LoginDialogProvider>
              <WalletApproval />
            </SessionProvider>
            <Toaster />
          </TooltipProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

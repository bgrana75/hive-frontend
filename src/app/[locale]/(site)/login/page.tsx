import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoginPageView } from "@/components/auth/login-page-view";
import { LanguageSelect } from "@/components/locale/language-select";
import { PageLayout } from "@/components/shell/page-layout";
import { Skeleton } from "@/components/ui/skeleton";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Login");
  return { title: t("title"), robots: { index: false } };
}

/** Log in with a Hive wallet. Static shell; the card reads `?next=` and the session in the browser. */
export default function LoginPage() {
  return (
    <PageLayout>
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <LoginPageView />
        </Suspense>
        {/* The language, reachable logged out on phones (the left navigation has it from lg). */}
        <div className="px-4 sm:px-0 lg:hidden">
          <Suspense fallback={null}>
            <LanguageSelect />
          </Suspense>
        </div>
      </div>
    </PageLayout>
  );
}

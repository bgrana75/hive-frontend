import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoginPageView } from "@/components/auth/login-page-view";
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
      <div className="mx-auto w-full max-w-md">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <LoginPageView />
        </Suspense>
      </div>
    </PageLayout>
  );
}

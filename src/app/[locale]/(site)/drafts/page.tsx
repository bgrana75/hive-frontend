import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { DraftList } from "@/components/draft/draft-list";
import { DraftListSkeleton } from "@/components/draft/draft-list-skeleton";
import { PageLayout, PageTitle } from "@/components/shell/page-layout";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { listDrafts } from "@/domain/draft/draft.data";
import { verifySession } from "@/domain/session/session.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Drafts");
  return { title: t("title"), robots: { index: false } };
}

/** The logged-in user's drafts of posts (private). Static frame; the list streams in with the session. */
export default async function DraftsPage() {
  const t = await getTranslations("Drafts");
  return (
    <PageLayout>
      <div className="flex flex-wrap items-end justify-between gap-3 px-3 pt-3 sm:px-0 sm:pt-0">
        <div className="flex min-w-0 flex-col gap-1">
          <PageTitle>{t("title")}</PageTitle>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button variant="brand" nativeButton={false} render={<Link href={routes.createPost()} />}>
          {t("newPost")}
        </Button>
      </div>
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense fallback={<DraftListSkeleton />}>
          <Drafts />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

async function Drafts() {
  const session = await verifySession(routes.drafts());
  const drafts = await listDrafts(session.account, "draft");
  return <DraftList initial={drafts} reference={new Date().toISOString()} />;
}

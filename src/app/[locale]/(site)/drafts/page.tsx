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
import type { DraftKind } from "@/domain/draft/draft";
import { listDrafts } from "@/domain/draft/draft.data";
import { verifySession } from "@/domain/session/session.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Drafts");
  return { title: t("title"), robots: { index: false } };
}

/** The logged-in user's drafts and templates of posts (private). Static frame; the lists stream in with the session. */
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
      <section aria-labelledby="drafts-heading" className="flex flex-col gap-2">
        <h2 id="drafts-heading" className="px-3 text-base font-semibold sm:px-0">
          {t("draftsHeading")}
        </h2>
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <Suspense fallback={<DraftListSkeleton />}>
            <DraftRows kind="draft" />
          </Suspense>
        </ErrorBoundary>
      </section>
      <section aria-labelledby="templates-heading" className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5 px-3 sm:px-0">
          <h2 id="templates-heading" className="text-base font-semibold">
            {t("templatesHeading")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("templatesDescription")}</p>
        </div>
        <ErrorBoundary title={t("error.title")} description={t("error.description")}>
          <Suspense fallback={<DraftListSkeleton rows={2} />}>
            <DraftRows kind="template" />
          </Suspense>
        </ErrorBoundary>
      </section>
    </PageLayout>
  );
}

async function DraftRows({ kind }: { kind: DraftKind }) {
  const session = await verifySession(routes.drafts());
  const drafts = await listDrafts(session.account, kind);
  return <DraftList initial={drafts} reference={new Date().toISOString()} kind={kind} />;
}

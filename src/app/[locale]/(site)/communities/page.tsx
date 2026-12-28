import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { CommunityRows } from "@/components/community/community-row";
import { CommunityRowsSkeleton } from "@/components/community/community-skeletons";
import { YourCommunitiesCard } from "@/components/community/joined-communities";
import { GovernanceEntryLink } from "@/components/governance/governance-entry-link";
import { PageLayout, PageTitle } from "@/components/shell/page-layout";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { ErrorBoundary } from "@/components/ui/error-state";
import { Pagination } from "@/components/ui/pagination";
import { SearchBox } from "@/components/ui/search-box";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { routes } from "@/config/routes";
import { DIRECTORY_QUERY_MAX_LENGTH, directoryPage, directoryQuery } from "@/domain/community/community";
import { getCommunityDirectory } from "@/domain/community/community.data";

type Props = PageProps<"/[locale]/communities">;

/**
 * The communities directory: a name filter, the viewer's own communities first (logged in, no
 * filter), then every community, most active first, paged. Each row has Join.
 */
export default async function CommunitiesPage({ searchParams }: Props) {
  const t = await getTranslations("Community");
  return (
    <PageLayout>
      <div className="flex flex-col gap-3 px-3 pt-3 sm:px-0 sm:pt-0">
        <div className="flex items-center justify-between gap-3">
          <PageTitle>{t("directory.title")}</PageTitle>
          <GovernanceEntryLink />
        </div>
        <Suspense fallback={<DirectorySearch query="" />}>
          <DirectorySearchFromParams searchParams={searchParams} />
        </Suspense>
      </div>
      <ErrorBoundary title={t("directory.error.title")} description={t("directory.error.description")}>
        <Suspense fallback={<CommunityRowsSkeleton />}>
          <Directory searchParams={searchParams} />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

async function DirectorySearch({ query }: { query: string }) {
  const t = await getTranslations("Community");
  return (
    <Form action={routes.communities()} role="search">
      <SearchBox
        name="q"
        defaultValue={query}
        maxLength={DIRECTORY_QUERY_MAX_LENGTH}
        label={t("directory.searchLabel")}
        placeholder={t("directory.searchPlaceholder")}
      />
    </Form>
  );
}

async function DirectorySearchFromParams({ searchParams }: Pick<Props, "searchParams">) {
  return <DirectorySearch query={directoryQuery((await searchParams).q)} />;
}

async function Directory({ searchParams }: Pick<Props, "searchParams">) {
  const t = await getTranslations("Community");
  const params = await searchParams;
  const query = directoryQuery(params.q);
  const page = directoryPage(params.page);
  const result = await getCommunityDirectory(query, page);
  const title = query ? t("directory.results", { query }) : t("directory.all");

  if (result.communities.length === 0) {
    return (
      <EmptyState
        title={query ? t("directory.empty.title") : t("directory.emptyPage.title")}
        description={query ? t("directory.empty.description") : undefined}
        action={
          <Button variant="secondary" nativeButton={false} render={<Link href={routes.communities()} />}>
            {t("directory.empty.action")}
          </Button>
        }
      />
    );
  }
  return (
    <>
      {query === "" && page === 1 ? <YourCommunitiesCard /> : null}
      <Card as="section" flushOnPhone aria-labelledby="directory-title">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <CardTitle id="directory-title">{title}</CardTitle>
          {query === "" ? <span className="text-xs text-muted-foreground">{t("directory.sortNote")}</span> : null}
        </div>
        <CommunityRows communities={result.communities} />
      </Card>
      {page > 1 || result.hasNext ? (
        <div className="px-3 sm:px-0">
          <Pagination
            previousHref={page > 1 ? routes.communities({ query, page: page - 1 }) : undefined}
            nextHref={result.hasNext ? routes.communities({ query, page: page + 1 }) : undefined}
            status={t("directory.page", { page })}
          />
        </div>
      ) : null}
    </>
  );
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Community");
  return { title: t("directory.title"), description: t("directory.description"), alternates: await seoAlternates(routes.communities(), "localised") };
}

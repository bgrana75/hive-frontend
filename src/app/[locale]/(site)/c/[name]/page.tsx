import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { cache, Suspense } from "react";

import { CommunityAboutCards, CommunityAboutPanel } from "@/components/community/community-about";
import { CommunityHeader } from "@/components/community/community-header";
import { PageHeaderSkeleton } from "@/components/community/community-skeletons";
import { PostFeedSkeleton } from "@/components/post/post-feed-skeleton";
import { ScopedPostFeed } from "@/components/post/scoped-post-feed";
import { PageLayout } from "@/components/shell/page-layout";
import { ErrorBoundary } from "@/components/ui/error-state";
import { seoAlternates } from "@/components/seo/seo-metadata";
import { routes } from "@/config/routes";
import type { CommunityProfile } from "@/domain/community/community";
import { getCommunityExtras, getCommunityProfile } from "@/domain/community/community.data";

type Props = PageProps<"/[locale]/c/[name]">;

/** One read per request for the header, the sidebar and the metadata (our mirror). */
const loadCommunity = cache((name: string) => getCommunityProfile(name));
/** Rules and team (hivemind), one read per request for the sidebar and the phone panel. Never awaited before the header. */
const loadExtras = cache((name: string) => getCommunityExtras(name));

/**
 * A community (`/c/hive-NNNNNN`), Reddit-style: the header with Join, the "About community" boxes
 * (sidebar on wide screens, a collapsed panel under the header otherwise), and the community's
 * posts with the same feed, sorts and cards as home (pinned posts first in Hot; no per-community
 * cap). The frame paints at once; the community (our mirror) and its feed stream in, and the
 * rules and team (hivemind) stream into the About boxes after them, so nothing the mirror has
 * waits on HafSQL. Only Hot's pinned posts do (`ScopedPostFeed`).
 */
export default async function CommunityPage({ params, searchParams }: Props) {
  const t = await getTranslations("Community");
  return (
    <PageLayout aside={<CommunitySidebar params={params} />}>
      <ErrorBoundary title={t("error.title")} description={t("error.description")}>
        <Suspense
          fallback={
            <>
              <PageHeaderSkeleton />
              <PostFeedSkeleton />
            </>
          }
        >
          <CommunityView params={params} searchParams={searchParams} />
        </Suspense>
      </ErrorBoundary>
    </PageLayout>
  );
}

/** The community for the URL: a name in another case moves to the stored (lower-case) one; unknown is a 404. */
async function communityFor(params: Props["params"]): Promise<CommunityProfile> {
  const { name } = await params;
  const lower = name.toLowerCase();
  if (lower !== name) permanentRedirect(routes.community(lower));
  const community = await loadCommunity(name);
  if (!community) notFound();
  return community;
}

async function CommunityView({ params, searchParams }: Props) {
  const community = await communityFor(params);
  return (
    <>
      <CommunityHeader community={community} />
      {/* Where the sidebar is hidden (below xl), the same boxes fold under the header. */}
      <div className="xl:hidden">
        <CommunityAboutPanel community={community} extras={loadExtras(community.name)} />
      </div>
      <ScopedPostFeed scope={{ kind: "community", name: community.name }} searchParams={searchParams} />
    </>
  );
}

async function CommunitySidebar({ params }: Pick<Props, "params">) {
  return (
    <Suspense fallback={null}>
      <SidebarBoxes params={params} />
    </Suspense>
  );
}

async function SidebarBoxes({ params }: Pick<Props, "params">) {
  const { name } = await params;
  // When the community fails or is unknown, the main column says so; the sidebar stays empty.
  const community = await loadCommunity(name).catch(() => null);
  return community ? <CommunityAboutCards community={community} extras={loadExtras(community.name)} /> : null;
}

/** Title (the community's), description (its about line) and the canonical URL. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { name } = await params;
  const community = await loadCommunity(name.toLowerCase()).catch(() => undefined);
  if (community === undefined) {
    const t = await getTranslations("Community");
    return { title: t("error.title") };
  }
  if (!community) {
    const t = await getTranslations("NotBuilt");
    return { title: t("communityNotFound.title") };
  }
  const description = community.about || (await getTranslations("Community"))("metaDescription", { title: community.title });
  return {
    title: community.title,
    description,
    alternates: await seoAlternates(community.url, "content"),
    openGraph: { type: "website", url: community.url, title: community.title, description, images: [community.avatarUrl] },
    twitter: { card: "summary", title: community.title, description },
  };
}

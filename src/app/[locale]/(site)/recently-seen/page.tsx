import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { PersonalPostList } from "@/components/post/personal-post-list";
import { PersonalPostsPage } from "@/components/post/personal-posts-page";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { RecentlySeenIcon } from "@/components/ui/icons";
import { routes } from "@/config/routes";
import { RECENTLY_SEEN } from "@/domain/reading/recently-seen";
import { loadMoreRecentlySeen } from "@/domain/reading/recently-seen.actions";
import { getRecentlySeenPage } from "@/domain/reading/recently-seen.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("RecentlySeen");
  return { title: t("title"), robots: { index: false } };
}

/** The posts that were on the logged-in user's screen lately (private, from their own reading history). */
export default async function RecentlySeenPage() {
  const t = await getTranslations("RecentlySeen");
  return (
    <PersonalPostsPage
      title={t("title")}
      description={t("description", { days: RECENTLY_SEEN.days })}
      error={{ title: t("error.title"), description: t("error.description") }}
    >
      <RecentlySeenList />
    </PersonalPostsPage>
  );
}

async function RecentlySeenList() {
  const t = await getTranslations("RecentlySeen");
  const result = await getRecentlySeenPage(null);
  if (result.status === "not-logged-in") redirect(routes.login(routes.recentlySeen()));
  if (result.status === "off") {
    return (
      <EmptyState
        icon={RecentlySeenIcon}
        title={t("off.title")}
        description={t("off.description")}
        action={
          <Button variant="secondary" nativeButton={false} render={<Link href={routes.privacySettings()} />}>
            {t("off.action")}
          </Button>
        }
      />
    );
  }
  return (
    <PersonalPostList
      listKey="recently-seen"
      feed="recently-seen"
      initialPage={result.page}
      load={loadMoreRecentlySeen}
      empty={{ title: t("empty.title"), description: t("empty.description", { days: RECENTLY_SEEN.days }) }}
    />
  );
}

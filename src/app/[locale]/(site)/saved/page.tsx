import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { PersonalPostList } from "@/components/post/personal-post-list";
import { PersonalPostsPage } from "@/components/post/personal-posts-page";
import { routes } from "@/config/routes";
import { loadMoreSavedPosts } from "@/domain/bookmark/bookmark.actions";
import { getSavedPage } from "@/domain/bookmark/bookmark.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Saved");
  return { title: t("title"), robots: { index: false } };
}

/** The logged-in user's saved posts (private). Static frame; the list streams in with the session. */
export default async function SavedPage() {
  const t = await getTranslations("Saved");
  return (
    <PersonalPostsPage title={t("title")} description={t("description")} error={{ title: t("error.title"), description: t("error.description") }}>
      <SavedList />
    </PersonalPostsPage>
  );
}

async function SavedList() {
  const t = await getTranslations("Saved");
  const result = await getSavedPage(null);
  if (result.status !== "ok") redirect(routes.login(routes.saved()));
  return (
    <PersonalPostList
      listKey="saved"
      feed="saved"
      initialPage={result.page}
      load={loadMoreSavedPosts}
      empty={{ title: t("empty.title"), description: t("empty.description") }}
    />
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { PersonalPostList } from "@/components/post/personal-post-list";
import { PersonalPostsPage } from "@/components/post/personal-posts-page";
import { routes } from "@/config/routes";
import { loadMoreNotInterested } from "@/domain/not-interested/not-interested.actions";
import { getNotInterestedPage } from "@/domain/not-interested/not-interested-page.data";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("NotInterested");
  return { title: t("title"), robots: { index: false } };
}

/** The posts the logged-in user marked "Not interested" (private), each with the menu item to undo it. Linked from Settings → Content. */
export default async function NotInterestedPage() {
  const t = await getTranslations("NotInterested");
  return (
    <PersonalPostsPage title={t("title")} description={t("description")} error={{ title: t("error.title"), description: t("error.description") }}>
      <NotInterestedList />
    </PersonalPostsPage>
  );
}

async function NotInterestedList() {
  const t = await getTranslations("NotInterested");
  const result = await getNotInterestedPage(null);
  if (result.status !== "ok") redirect(routes.login(routes.notInterested()));
  return (
    <PersonalPostList
      listKey="not-interested"
      feed="other"
      initialPage={result.page}
      load={loadMoreNotInterested}
      empty={{ title: t("empty.title"), description: t("empty.description") }}
      showNotInterested
    />
  );
}

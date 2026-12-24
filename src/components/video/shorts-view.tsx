import { getTranslations } from "next-intl/server";

import { DegradedNotice } from "@/components/shell/degraded-notice";
import { EmptyState } from "@/components/ui/empty";
import { ErrorState } from "@/components/ui/error-state";
import { VideosIcon } from "@/components/ui/icons";
import { getShortsFeed } from "@/domain/video/short-feed.data";

import { ShortsFeed } from "./shorts-feed";

/**
 * The Shorts feed's first page for whoever is asking (`getShortsFeed`: public and cached logged
 * out, ranked for the reader logged in, never cached), with its states: 3Speak unavailable (and no
 * earlier list to show), degraded (an earlier list, said so), empty (none in the window, or every
 * one already watched).
 */
export async function ShortsView() {
  const t = await getTranslations("Videos.shorts");
  const result = await getShortsFeed(null);
  if (result.status === "unavailable") return <ErrorState title={t("unavailable.title")} description={t("unavailable.description")} />;
  const { page, personal, degraded } = result;
  return (
    <>
      {degraded ? <DegradedNotice area="shorts" /> : null}
      {page.shorts.length === 0 ? (
        <EmptyState
          icon={VideosIcon}
          title={personal ? t("caughtUp.title") : t("empty.title")}
          description={personal ? t("caughtUp.description") : t("empty.description")}
        />
      ) : (
        <ShortsFeed initialPage={page} personal={personal} />
      )}
    </>
  );
}

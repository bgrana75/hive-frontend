import Link from "next/link";
import { useTranslations } from "next-intl";

import { QUIET_PLACE_LINK } from "@/components/community/community-link";
import type { TopicRef } from "@/domain/post/post";

/** "#tag", linking to the topic page, in the quiet style of PostMeta's "in <place>" (like `CommunityLink variant="quiet"`). */
export function TopicLink({ topic }: { topic: TopicRef }) {
  const t = useTranslations("Post");
  return (
    <Link href={topic.url} className={QUIET_PLACE_LINK}>
      {t("topic", { tag: topic.tag })}
    </Link>
  );
}

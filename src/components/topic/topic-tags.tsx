import Link from "next/link";
import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import type { TopicRef } from "@/domain/post/post";

/** A post's tags as "#tag" pills, each linking to its topic. Nothing when there are none. */
export function TopicTags({ tags }: { tags: TopicRef[] }) {
  const t = useTranslations("Post");
  if (tags.length === 0) return null;
  return (
    <ul aria-label={t("tagsLabel")} className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <li key={tag.tag}>
          <Badge render={<Link href={tag.url} />}>{t("topic", { tag: tag.tag })}</Badge>
        </li>
      ))}
    </ul>
  );
}

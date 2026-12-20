import Link from "next/link";
import { useTranslations } from "next-intl";

import { Avatar } from "@/components/ui/avatar";
import type { TopicRef } from "@/domain/post/post";

/** "#tag", linking to the topic page: the header of a card for a post in no community. */
export function TopicLink({ topic }: { topic: TopicRef }) {
  const t = useTranslations("Post");
  const label = t("topic", { tag: topic.tag });
  return (
    <Link
      href={topic.url}
      className="focus-ring inline-flex min-w-0 items-center gap-2 rounded-sm font-semibold text-foreground hover:underline"
    >
      <Avatar name={topic.tag} size="xs" decorative />
      <span className="truncate">{label}</span>
    </Link>
  );
}

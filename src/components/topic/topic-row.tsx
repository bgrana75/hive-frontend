import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";

import { TopicIcon } from "@/components/ui/icons";
import type { TopicResult } from "@/domain/post/topic-directory";

const SIGN_SIZE = {
  sm: { frame: "size-8", icon: "size-4" },
  md: { frame: "size-10", icon: "size-4.5" },
  xl: { frame: "size-16", icon: "size-7" },
} as const;

/**
 * The topic sign: a tag has no picture, so a round sign takes the place and size the community
 * picture would have (Avatar's sizes): a suggestion (sm), a list row (md), a topic page header (xl).
 */
export function TopicSign({ size = "md" }: { size?: keyof typeof SIGN_SIZE }) {
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground ${SIGN_SIZE[size].frame}`}>
      <TopicIcon className={SIGN_SIZE[size].icon} />
    </span>
  );
}

/** A topic in a list (search results): the sign, "#tag" linking to its page, and its recent post count. No Join: Hive cannot follow tags. */
export function TopicRow({ topic }: { topic: TopicResult }) {
  const p = useTranslations("Post");
  const t = useTranslations("Search.topic");
  const format = useFormatter();
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
      <TopicSign />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link href={topic.url} className="focus-ring w-fit max-w-full truncate rounded-sm text-sm font-semibold hover:underline">
          {p("topic", { tag: topic.tag })}
        </Link>
        <p className="truncate text-xs text-muted-foreground">{t("posts", { count: topic.posts, formatted: format.number(topic.posts) })}</p>
      </div>
    </li>
  );
}

/** Rows of topics, divided by hairlines. */
export function TopicRows({ topics, label }: { topics: TopicResult[]; label?: string }) {
  return (
    <ul aria-label={label} className="flex flex-col divide-y divide-border">
      {topics.map((topic) => (
        <TopicRow key={topic.tag} topic={topic} />
      ))}
    </ul>
  );
}

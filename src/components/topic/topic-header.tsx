import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";
import { TopicIcon } from "@/components/ui/icons";

/**
 * The top of a topic page: the tag as the page's h1, with a line saying what the page lists.
 * Hive has no way to follow a tag, so there is no Join.
 */
export function TopicHeader({ tag }: { tag: string }) {
  const t = useTranslations("Topic");
  return (
    <Card as="section" padding="lg" flushOnPhone aria-labelledby="topic-title" data-slot="topic-header">
      <div className="flex items-center gap-4">
        {/* A tag has no picture: the topic sign, in the size and shape of the community picture. */}
        <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <TopicIcon className="size-7" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 id="topic-title" className="text-[22px] leading-tight font-bold [overflow-wrap:anywhere] sm:text-[26px]">
            {t("title", { tag })}
          </h1>
          <p className="text-[13px] text-muted-foreground">{t("description", { tag })}</p>
        </div>
      </div>
    </Card>
  );
}

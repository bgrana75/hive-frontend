import { useTranslations } from "next-intl";

import { Card } from "@/components/ui/card";

import { TopicSign } from "./topic-row";
import { PageTitle } from "@/components/shell/page-title";

/**
 * The top of a topic page: the tag as the page's h1, with a line saying what the page lists.
 * Hive has no way to follow a tag, so there is no Join.
 */
export function TopicHeader({ tag }: { tag: string }) {
  const t = useTranslations("Topic");
  return (
    <Card as="section" padding="lg" flushOnPhone aria-labelledby="topic-title" data-slot="topic-header">
      <div className="flex items-center gap-4">
        <TopicSign size="xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <PageTitle id="topic-title">
            {t("title", { tag })}
          </PageTitle>
          <p className="text-[13px] text-muted-foreground">{t("description", { tag })}</p>
        </div>
      </div>
    </Card>
  );
}

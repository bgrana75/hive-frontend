import { useTranslations } from "next-intl";

import { Card, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { POPULAR_COMMUNITIES_LIMIT } from "@/domain/community/community";

/** The Popular communities box while its list loads: same title and row height, no shift. */
export function PopularCommunitiesSkeleton() {
  const t = useTranslations("Sidebar");
  return (
    <Card as="section" aria-busy>
      <CardTitle>{t("popularCommunities")}</CardTitle>
      <ul className="flex flex-col">
        {Array.from({ length: POPULAR_COMMUNITIES_LIMIT }, (_, index) => (
          <li key={index} className="flex items-center gap-2.5 py-2">
            <Skeleton className="size-8 rounded-full" />
            <Skeleton className="h-3.5 flex-1" />
            <Skeleton className="h-3.5 w-12" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

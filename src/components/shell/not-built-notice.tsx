import Link from "next/link";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { routes } from "@/config/routes";

/** Features that have a route but no page yet. Each is a key of the `NotBuilt` messages. */
export type NotBuiltFeature =
  | "post"
  | "alerts"
  | "forYou"
  | "notFound"
  | "postNotFound"
  | "communityNotFound"
  | "userNotFound"
  | "topicNotFound";

/** The notice of NotBuiltPage without the page columns, for a page that composes its own (the post page's "not found"). */
export function NotBuiltNotice({ feature }: { feature: NotBuiltFeature }) {
  const t = useTranslations("NotBuilt");
  return (
    <div className="px-3 pt-3 sm:px-0 sm:pt-0">
      <h1 className="sr-only">{t(`${feature}.title`)}</h1>
      <EmptyState
        title={t(`${feature}.title`)}
        description={t(`${feature}.description`)}
        action={
          <Button variant="secondary" nativeButton={false} render={<Link href={routes.home()} />}>
            {t("back")}
          </Button>
        }
      />
    </div>
  );
}

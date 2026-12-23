import type { Metadata } from "next";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { routes } from "@/config/routes";

import { PageLayout } from "./page-layout";

/** Features that have a route but no page yet. Each is a key of the `NotBuilt` messages. */
export type NotBuiltFeature =
  | "search"
  | "community"
  | "communities"
  | "topic"
  | "post"
  | "profile"
  | "snaps"
  | "alerts"
  | "forYou"
  | "following"
  | "notFound"
  | "postNotFound";

/**
 * The ONE "not built yet" page: the shell with an EmptyState saying the feature is coming and a
 * way back to the feed, so no link in the app is a dead end or a 404. A route that is not built
 * yet is `export default () => <NotBuiltPage feature="…" />` plus `notBuiltMetadata`.
 */
export function NotBuiltPage({ feature }: { feature: NotBuiltFeature }) {
  return (
    <PageLayout>
      <NotBuiltNotice feature={feature} />
    </PageLayout>
  );
}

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

/** The <title> of a not-built page. */
export async function notBuiltMetadata(feature: NotBuiltFeature): Promise<Metadata> {
  const t = await getTranslations("NotBuilt");
  return { title: t(`${feature}.title`) };
}

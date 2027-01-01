import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { NotBuiltNotice, type NotBuiltFeature } from "./not-built-notice";
import { PageLayout } from "./page-layout";

export { NotBuiltNotice, type NotBuiltFeature };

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

/** The <title> of a not-built page. */
export async function notBuiltMetadata(feature: NotBuiltFeature): Promise<Metadata> {
  const t = await getTranslations("NotBuilt");
  return { title: t(`${feature}.title`) };
}

"use client";

import { useTranslations } from "next-intl";

import type { MissingKind } from "@/domain/existence/existence";

import { NotBuiltNotice, type NotBuiltFeature } from "./not-built-notice";
import { useDocumentTitle } from "./use-document-title";

/** The notice of each missing kind (`null`: any other unknown URL). */
const FEATURE: Record<MissingKind, NotBuiltFeature> = {
  post: "postNotFound",
  account: "userNotFound",
  community: "communityNotFound",
  topic: "topicNotFound",
};

export const missingFeatureOf = (kind: MissingKind | null): NotBuiltFeature => (kind ? FEATURE[kind] : "notFound");

/**
 * The ONE "not found" notice of an unknown post, account, community, topic or URL, without the page
 * columns: `MissingPage`'s body, and what a browser view shows when the nodes say it does not exist
 * (docs/HAFSQL_NOTES.md §20). `setsTitle`: the tab title is the notice's (a browser view, whose
 * server metadata could not know).
 */
export function MissingNotice({ kind, setsTitle = false }: { kind: MissingKind | null; setsTitle?: boolean }) {
  const t = useTranslations("NotBuilt");
  const feature = missingFeatureOf(kind);
  useDocumentTitle(setsTitle ? t(`${feature}.title`) : null);
  return <NotBuiltNotice feature={feature} />;
}

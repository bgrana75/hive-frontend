import type { Metadata } from "next";

import { PendingPostSwitch } from "@/components/post/pending-post";
import type { MissingKind } from "@/domain/existence/existence";

import { NotBuiltNotice, NotBuiltPage, notBuiltMetadata, type NotBuiltFeature } from "./not-built";
import { PageLayout } from "./page-layout";

/** The notice of each missing kind (`null`: any other unknown URL). */
const FEATURE: Record<MissingKind, NotBuiltFeature> = {
  post: "postNotFound",
  account: "userNotFound",
  community: "communityNotFound",
  topic: "topicNotFound",
};

const featureOf = (kind: MissingKind | null): NotBuiltFeature => (kind ? FEATURE[kind] : "notFound");

/**
 * The ONE "not found" page body for an unknown post, account, community, topic or URL: the shared
 * NotBuilt notice and a way back. Used by every not-found.tsx: the routes' own (when a page's
 * notFound() runs in the stream) and the root one (when the proxy answers with a 404 status, the
 * kind in a request header; src/domain/existence). An unknown post right after its author posted
 * it from this tab shows as pending instead (PendingPostSwitch), until the page can show it.
 */
export function MissingPage({ kind }: { kind: MissingKind | null }) {
  if (kind !== "post") return <NotBuiltPage feature={featureOf(kind)} />;
  return (
    <PageLayout>
      <PendingPostSwitch state="missing">
        <NotBuiltNotice feature="postNotFound" />
      </PendingPostSwitch>
    </PageLayout>
  );
}

/** The <title> of a not-found page. */
export function missingMetadata(kind: MissingKind | null): Promise<Metadata> {
  return notBuiltMetadata(featureOf(kind));
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { PostComposer, PostComposerSkeleton } from "@/components/post/post-composer";
import { PageLayout } from "@/components/shell/page-layout";
import { EmptyState } from "@/components/ui/empty";
import { routes } from "@/config/routes";
import { getCommunity } from "@/domain/community/community.data";
import { toCommunityRef } from "@/domain/community/community";
import { communityOf } from "@/domain/content/content";
import { draftIdSchema } from "@/domain/draft/draft";
import { getDraft } from "@/domain/draft/draft.data";
import { getEditablePost } from "@/domain/post/post-source.data";
import { verifySession } from "@/domain/session/session.data";

type Props = PageProps<"/[locale]/submit">;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("PostComposer");
  return { title: t("titleCreate"), robots: { index: false } };
}

/**
 * Create a post (`/submit`, `?community=hive-NNN` preselects where), or edit one of the viewer's
 * posts (`/submit?edit=<permlink>`), or continue one of the viewer's drafts (`/submit?draft=<id>`), or start from one of their templates (`?template=<id>`). Login required (proxy.ts redirects optimistically; the page
 * checks again and comes back here after login). Static shell; the form streams in.
 */
export default function SubmitPage({ searchParams }: Props) {
  return (
    <PageLayout widensForSplit>
      <Suspense fallback={<PostComposerSkeleton />}>
        <Composer searchParams={searchParams} />
      </Suspense>
    </PageLayout>
  );
}

const single = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

async function Composer({ searchParams }: Pick<Props, "searchParams">) {
  const params = await searchParams;
  const edit = single(params.edit);
  const communityName = communityOf(single(params.community) ?? "");
  const session = await verifySession(edit ? routes.editPost(edit) : routes.createPost({ community: communityName ?? undefined }));

  if (edit !== undefined) {
    const post = await getEditablePost(session.account, edit).catch(() => null);
    if (!post) {
      const t = await getTranslations("PostComposer.editUnavailable");
      return <EmptyState title={t("title")} description={t("description")} />;
    }
    return <PostComposer key={`edit:${edit}`} mode="edit" account={session.account} post={post} />;
  }

  // A draft that is gone (deleted, or its post published) opens a blank composer.
  // A template (`?template=`) starts a new post from it.
  const draftId = draftIdSchema.safeParse(single(params.draft));
  const templateId = draftIdSchema.safeParse(single(params.template));
  const [community, draft, template] = await Promise.all([
    communityName ? getCommunity(communityName).catch(() => null) : null,
    draftId.success ? getDraft(session.account, draftId.data).catch(() => null) : null,
    templateId.success ? getDraft(session.account, templateId.data).catch(() => null) : null,
  ]);
  const ref = communityName ? toCommunityRef(communityName, community?.title ?? null) : null;
  const opened = draft?.kind === "draft" ? draft : null;
  const startFrom = opened === null && template?.kind === "template" ? template : null;
  return (
    <PostComposer
      key={`create:${communityName ?? ""}:${opened?.id ?? ""}:${startFrom?.id ?? ""}`}
      mode="create"
      account={session.account}
      community={ref}
      draft={opened}
      template={startFrom}
    />
  );
}

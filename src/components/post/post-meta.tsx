import { useTranslations } from "next-intl";

import { CommunityLink } from "@/components/community/community-link";
import { TopicLink } from "@/components/topic/topic-link";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { PostSummary } from "@/domain/post/post";

export type PostMetaProps = {
  post: Pick<PostSummary, "community" | "topic" | "author" | "createdAt">;
  /** ISO "now" the data was computed at: the server's reference for the time label. */
  reference: string;
  /** ISO time of the last edit, when the post shows "edited". */
  editedAt?: string | null;
};

/** The line above a post's title: community (or topic), author, age, and "edited". Cards and the post page. */
export function PostMeta({ post, reference, editedAt = null }: PostMetaProps) {
  const t = useTranslations("Post");
  const place = post.community ? (
    <CommunityLink community={post.community} />
  ) : post.topic ? (
    <TopicLink topic={post.topic} />
  ) : null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
      {place}
      {place ? <span aria-hidden>{t("separator")}</span> : null}
      <UserLink user={post.author} />
      <span aria-hidden>{t("separator")}</span>
      <RelativeTime date={post.createdAt} reference={reference} />
      {editedAt ? (
        <>
          <span aria-hidden>{t("separator")}</span>
          <span>{t("edited")}</span>
        </>
      ) : null}
    </div>
  );
}

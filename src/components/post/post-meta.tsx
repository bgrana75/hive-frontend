import { useTranslations } from "next-intl";

import { CommunityLink } from "@/components/community/community-link";
import { TopicLink } from "@/components/topic/topic-link";
import { Badge } from "@/components/ui/badge";
import { NewUsersIcon, PinnedIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { PostSummary } from "@/domain/post/post";

export type PostMetaProps = {
  post: Pick<PostSummary, "community" | "topic" | "author" | "createdAt" | "newAuthorDays">;
  /** ISO "now" the data was computed at: the server's reference for the time label. */
  reference: string;
  /** ISO time of the last edit, when the post shows "edited". */
  editedAt?: string | null;
  /** Leave out "in <community>": on the community's own page, whose header already says it. */
  hideCommunity?: boolean;
  /** Leave out the author: on their own profile, whose header already says who it is. */
  hideAuthor?: boolean;
  /** Pinned by the community's moderators: a "Pinned" badge ends the line. */
  pinned?: boolean;
};

/**
 * The line above a post's title, author first (owner, 2026-12-23): the author's avatar and name in
 * the strong style, then "in <community>" (or "in #topic") quietly, the age and "edited". One line
 * that never wraps: a long community name is truncated, the author never is. Cards and the post page.
 * In the New users feed a "New · n days" badge ends the line (`post.newAuthorDays`).
 */
export function PostMeta({ post, reference, editedAt = null, hideCommunity = false, hideAuthor = false, pinned = false }: PostMetaProps) {
  const t = useTranslations("Post");
  const place = hideCommunity ? null : post.community ? (
    <CommunityLink community={post.community} variant="quiet" />
  ) : post.topic ? (
    <TopicLink topic={post.topic} />
  ) : null;
  return (
    <div className="flex min-w-0 items-center gap-x-2 text-[13px] whitespace-nowrap text-muted-foreground">
      {hideAuthor ? null : <UserLink user={post.author} variant="byline" />}
      {place ? (
        <>
          {hideAuthor ? null : <span aria-hidden>{t("separator")}</span>}
          <span className="min-w-0 truncate">
            {t("in")} {place}
          </span>
        </>
      ) : null}
      {hideAuthor && !place ? null : (
        <span aria-hidden className="shrink-0">
          {t("separator")}
        </span>
      )}
      <span className="shrink-0">
        <RelativeTime date={post.createdAt} reference={reference} />
      </span>
      {editedAt ? (
        <>
          <span aria-hidden className="shrink-0">
            {t("separator")}
          </span>
          <span className="shrink-0">{t("edited")}</span>
        </>
      ) : null}
      {post.newAuthorDays !== undefined ? (
        <Badge title={t("newAuthorTitle", { days: post.newAuthorDays })}>
          <NewUsersIcon aria-hidden />
          {t("newAuthor", { days: post.newAuthorDays })}
        </Badge>
      ) : null}
      {pinned ? (
        <Badge>
          <PinnedIcon aria-hidden />
          {t("pinned")}
        </Badge>
      ) : null}
    </div>
  );
}

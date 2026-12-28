import { useTranslations } from "next-intl";

import { CommunityLink } from "@/components/community/community-link";
import { META_LINE } from "@/components/content/meta-line";
import { TopicLink } from "@/components/topic/topic-link";
import { Badge } from "@/components/ui/badge";
import { CrossPostIcon, NewUsersIcon, PinnedIcon, ReblogIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { PostSummary } from "@/domain/post/post";

export type PostMetaProps = {
  post: Pick<PostSummary, "community" | "topic" | "author" | "authorReputation" | "createdAt" | "newAuthorDays" | "rebloggedBy" | "crossPost">;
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
 * What the right end of a post's meta line shows (owner, 2026-12-26, like PeakD): the post's
 * community; a post in no community its topic ("#tag"); nothing when there is neither. On a
 * community's own page (`hideCommunity`) the community is not repeated, except on a cross-post's card
 * there, whose original lives in another community.
 */
export function postMetaPlace(post: Pick<PostSummary, "community" | "topic" | "crossPost">, hideCommunity: boolean): "community" | "topic" | null {
  if (post.community) return !hideCommunity || post.crossPost ? "community" : null;
  return post.topic ? "topic" : null;
}

/**
 * The line above a post's title (owner, 2026-12-23 and 2026-12-26): the author leads, avatar and
 * @name in bold, then the age (and "edited", the New users badge, Pinned); the place sits at the
 * right end of the same line (`postMetaPlace`), quiet: the community's small picture and title, or
 * the topic. The author's reputation follows the name as a small muted number when the row carries it
 * (`post.authorReputation`; absent when unknown). Every word shares one baseline (`META_LINE`).
 * One line that never wraps: the place truncates, the author never does. Cards (both
 * views: in the compact row it ends left of the thumbnail), the post page, search, profiles, Saved.
 * In feeds of entries (Following, a profile's Blog view) a reblogged post gets a quiet "Reblogged by
 * @name" line above it (`post.rebloggedBy`, "and n others" when several people the viewer follows
 * did). A card or page standing for a cross-post gets a quiet "Cross-posted by @name to <community>"
 * line above it (`post.crossPost`); the rest of the line is the original's, its community included
 * even on the target community's page (the original is not in that community).
 */
export function PostMeta({ post, reference, editedAt = null, hideCommunity = false, hideAuthor = false, pinned = false }: PostMetaProps) {
  const t = useTranslations("Post");
  const separator = (
    <span aria-hidden className="shrink-0">
      {t("separator")}
    </span>
  );
  const place = postMetaPlace(post, hideCommunity);
  return (
    <>
      {post.rebloggedBy ? <RebloggedByLine rebloggedBy={post.rebloggedBy} /> : null}
      {post.crossPost ? <CrossPostedLine crossPost={post.crossPost} hideCommunity={hideCommunity} /> : null}
      {/* A container, so the line can make room by its own width (a compact row beside its thumbnail, a phone). */}
      <div className="@container w-full min-w-0" data-slot="post-meta" data-place={place ?? "none"}>
        <div className={`${META_LINE} text-[13px]`}>
        {hideAuthor ? null : (
          <>
            <span className="shrink-0">
              <UserLink user={post.author} variant="byline" avatarNeedsRoom reputation={post.authorReputation} />
            </span>
            {separator}
          </>
        )}
        <span className="shrink-0">
          <RelativeTime date={post.createdAt} reference={reference} />
        </span>
        {editedAt ? (
          <>
            {separator}
            <span className="shrink-0">{t("edited")}</span>
          </>
        ) : null}
        {post.newAuthorDays !== undefined ? (
          // A pill is centred on the line (META_LINE); its own baseline would be its icon's bottom edge.
          <span className="flex self-center">
            <Badge title={t("newAuthorTitle", { days: post.newAuthorDays })}>
              <NewUsersIcon aria-hidden />
              {/* On a narrow line the badge keeps its icon; the words stay for screen readers and in the title. */}
              <span className="sr-only @min-[26rem]:not-sr-only">{t("newAuthor", { days: post.newAuthorDays })}</span>
            </Badge>
          </span>
        ) : null}
        {pinned ? (
          <span className="flex self-center">
            <Badge>
              <PinnedIcon aria-hidden />
              {t("pinned")}
            </Badge>
          </span>
        ) : null}
        {place ? (
          // The place, quiet at the far end, in the room the left part leaves: it gives way (ellipsis, then
          // the community's picture alone, then nothing) before anything on the left, and is left out of a
          // line too narrow to show it readably (a compact row beside its thumbnail on a phone).
          <span className="hidden min-w-0 flex-1 justify-end ps-2 @min-[18rem]:flex" data-slot="post-place">
            {place === "community" && post.community ? (
              <CommunityLink community={post.community} variant="place" />
            ) : post.topic ? (
              <span className="min-w-0 truncate">
                <TopicLink topic={post.topic} />
              </span>
            ) : null}
          </span>
        ) : null}
        </div>
      </div>
    </>
  );
}

/** "↻ Reblogged by @name and n others": who brought the post into this feed. */
/** "Cross-posted by @name to <community>"; the community is left out on that community's own page. */
function CrossPostedLine({ crossPost, hideCommunity }: { crossPost: NonNullable<PostSummary["crossPost"]>; hideCommunity: boolean }) {
  const t = useTranslations("Post");
  return (
    <div className="-mb-1 flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground" data-slot="cross-posted-by">
      <CrossPostIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        {t("crossPostedBy")} <UserLink user={crossPost.by} />
        {crossPost.community && !hideCommunity ? (
          <>
            {" "}
            {t("crossPostedTo")} <CommunityLink community={crossPost.community} variant="quiet" />
          </>
        ) : null}
      </span>
    </div>
  );
}

function RebloggedByLine({ rebloggedBy }: { rebloggedBy: NonNullable<PostSummary["rebloggedBy"]> }) {
  const t = useTranslations("Post");
  return (
    <div className="-mb-1 flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground" data-slot="reblogged-by">
      <ReblogIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        {t("rebloggedBy")} <UserLink user={rebloggedBy.by} />
        {rebloggedBy.others > 0 ? <> {t("rebloggedOthers", { count: rebloggedBy.others })}</> : null}
      </span>
    </div>
  );
}

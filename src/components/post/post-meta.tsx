import { useTranslations } from "next-intl";

import { CommunityLink } from "@/components/community/community-link";
import { TopicLink } from "@/components/topic/topic-link";
import { Badge } from "@/components/ui/badge";
import { CrossPostIcon, NewUsersIcon, PinnedIcon, ReblogIcon } from "@/components/ui/icons";
import { RelativeTime } from "@/components/ui/relative-time";
import { UserLink } from "@/components/user/user-link";
import type { PostSummary } from "@/domain/post/post";

export type PostMetaProps = {
  post: Pick<PostSummary, "community" | "topic" | "author" | "createdAt" | "newAuthorDays" | "rebloggedBy" | "crossPost">;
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
 * What leads a post's meta line (owner, 2026-12-26, Reddit's order): the community when the post is in
 * one and the line shows it, else the author. On a community's own page (`hideCommunity`) the author
 * leads again, except on a cross-post's card there, whose original lives in another community.
 */
export function postMetaLead(post: Pick<PostSummary, "community" | "crossPost">, hideCommunity: boolean): "community" | "author" {
  return post.community && (!hideCommunity || post.crossPost) ? "community" : "author";
}

/**
 * The line above a post's title. In a community (`postMetaLead`): the community's picture and title in
 * the strong style, then "· @author · age" quietly, Reddit's compact order. Otherwise the author's
 * avatar and name lead, then "in #topic" (a post in no community) and the age. One line that never
 * wraps: a long community title is truncated, the author never is. Cards and the post page.
 * In the New users feed a "New · n days" badge ends the line (`post.newAuthorDays`). In feeds of
 * entries (Following, a profile's Blog view) a reblogged post gets a quiet "Reblogged by @name"
 * line above it (`post.rebloggedBy`, "and n others" when several people the viewer follows did).
 * A card or page standing for a cross-post gets a quiet "Cross-posted by @name to <community>" line
 * above it (`post.crossPost`); the rest of the line is the original's, its community included even on
 * the target community's page (the original is not in that community).
 */
export function PostMeta({ post, reference, editedAt = null, hideCommunity = false, hideAuthor = false, pinned = false }: PostMetaProps) {
  const t = useTranslations("Post");
  const separator = (
    <span aria-hidden className="shrink-0">
      {t("separator")}
    </span>
  );
  const communityLeads = postMetaLead(post, hideCommunity) === "community" && post.community !== null;
  // The quiet "in #topic" of an author-led line: a post in no community (a community the line hides is left out).
  const topic = !communityLeads && !post.community && post.topic ? <TopicLink topic={post.topic} /> : null;
  return (
    <>
      {post.rebloggedBy ? <RebloggedByLine rebloggedBy={post.rebloggedBy} /> : null}
      {post.crossPost ? <CrossPostedLine crossPost={post.crossPost} hideCommunity={hideCommunity} /> : null}
      <div className="flex min-w-0 items-center gap-x-1.5 text-[13px] whitespace-nowrap text-muted-foreground" data-slot="post-meta" data-lead={communityLeads ? "community" : "author"}>
        {communityLeads && post.community ? (
          <>
            <CommunityLink community={post.community} />
            {hideAuthor ? null : (
              <>
                {separator}
                <span className="shrink-0">
                  <UserLink user={post.author} />
                </span>
              </>
            )}
          </>
        ) : (
          <>
            {hideAuthor ? null : <UserLink user={post.author} variant="byline" />}
            {topic ? (
              <>
                {hideAuthor ? null : separator}
                <span className="min-w-0 truncate">
                  {t("in")} {topic}
                </span>
              </>
            ) : null}
          </>
        )}
        {hideAuthor && !communityLeads && !topic ? null : separator}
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

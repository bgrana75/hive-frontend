import { absoluteUrl, routes } from "@/config/routes";
import { SITE } from "@/config/site";
import { embedPlayerUrl } from "@/domain/content/embed";
import type { PostDetail } from "@/domain/post/post";
import type { UserProfile } from "@/domain/user/user";

/**
 * Structured data (schema.org JSON-LD) for search engines: the ONE builder module (docs/SEO.md
 * "Structured data"). Pure; built from the DTOs a page already holds, never from extra reads, and
 * rendered by the one `JsonLd` component (src/components/seo), which writes `serializeJsonLd`.
 *
 * Types:
 * - WebSite (+ SearchAction on our search) on the home page.
 * - DiscussionForumPosting for a post: schema.org's SocialMediaPosting for a thread people reply to,
 *   which is what a Hive post with its comments is, and the type Google documents for forum and
 *   community content. Article would claim editorial content. Counts: comments and likes (ours);
 *   the payout is never presented as a rating or a price.
 * - VideoObject inside it, only for a post that leads with a video AND has a still (Google requires
 *   name, thumbnailUrl and uploadDate; we give an embed or file URL too).
 * - BreadcrumbList for a post in a community (site → community → post): the one real hierarchy.
 * - ProfilePage with a Person on a profile.
 */

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue | undefined };
export type JsonLd = { [key: string]: JsonValue | undefined };

const CONTEXT = "https://schema.org";

/**
 * JSON for inside a `<script type="application/ld+json">`: `<`, `>` and `&` written as unicode
 * escapes so user text can never close the script or open a tag (Next.js JSON-LD guide), and the
 * line separators U+2028 / U+2029 escaped as well. The result is still the same JSON.
 */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** The search template's placeholder, as schema.org's SearchAction names it. */
const SEARCH_TERM = "search_term_string";

/** The site and its search, for the home page. */
export function websiteJsonLd(): JsonLd {
  const marker = "__term__";
  return {
    "@context": CONTEXT,
    "@type": "WebSite",
    name: SITE.name,
    url: absoluteUrl(routes.home()),
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: absoluteUrl(routes.search(marker)).replace(marker, `{${SEARCH_TERM}}`) },
      "query-input": `required name=${SEARCH_TERM}`,
    },
  };
}

const counter = (type: string, count: number): JsonLd => ({
  "@type": "InteractionCounter",
  interactionType: `${CONTEXT}/${type}`,
  userInteractionCount: count,
});

const person = (name: string, url: string): JsonLd => ({ "@type": "Person", name, url: absoluteUrl(url) });

/** The video a post leads with, when we have every field Google requires; else undefined. */
function videoOf(post: PostDetail): JsonLd | undefined {
  if (!post.video || !post.thumbnailUrl) return undefined;
  const player = embedPlayerUrl(post.video.provider, post.video.id);
  if (!player) return undefined;
  return {
    "@type": "VideoObject",
    name: post.title,
    description: post.excerpt || post.title,
    thumbnailUrl: absoluteUrl(post.thumbnailUrl),
    uploadDate: post.createdAt,
    // A file plays from its host; YouTube and 3Speak from their player page.
    ...(post.video.provider === "video" ? { contentUrl: player } : { embedUrl: player }),
  };
}

/** A post's page (not a reply's permalink): the posting, and its breadcrumbs when it is in a community. */
export function postJsonLd(post: PostDetail): JsonLd {
  const url = absoluteUrl(post.url);
  const posting: JsonLd = {
    "@type": "DiscussionForumPosting",
    "@id": url,
    url,
    headline: post.title,
    text: post.excerpt || undefined,
    image: post.thumbnailUrl ? absoluteUrl(post.thumbnailUrl) : undefined,
    datePublished: post.createdAt,
    dateModified: post.editedAt ?? post.createdAt,
    author: person(post.author.name, post.author.profileUrl),
    commentCount: post.replyCount,
    interactionStatistic: [counter("CommentAction", post.replyCount), counter("LikeAction", post.likeCount)],
    keywords: post.tags.length > 0 ? post.tags.map((tag) => tag.tag).join(", ") : undefined,
    video: videoOf(post),
  };
  if (!post.community) return { "@context": CONTEXT, ...posting };
  const breadcrumbs: JsonLd = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: SITE.name, item: absoluteUrl(routes.home()) },
      { "@type": "ListItem", position: 2, name: post.community.title, item: absoluteUrl(post.community.url) },
      { "@type": "ListItem", position: 3, name: post.title, item: url },
    ],
  };
  return { "@context": CONTEXT, "@graph": [posting, breadcrumbs] };
}

/** A profile's page: ProfilePage about a Person, with follower counts. */
export function profileJsonLd(profile: UserProfile): JsonLd {
  return {
    "@context": CONTEXT,
    "@type": "ProfilePage",
    url: absoluteUrl(profile.profileUrl),
    mainEntity: {
      "@type": "Person",
      name: profile.displayName,
      alternateName: `@${profile.name}`,
      identifier: profile.name,
      url: absoluteUrl(profile.profileUrl),
      image: absoluteUrl(profile.avatarUrl),
      description: profile.about ?? undefined,
      sameAs: profile.website ? [profile.website.href] : undefined,
      interactionStatistic: counter("FollowAction", profile.followers),
      agentInteractionStatistic: counter("FollowAction", profile.following),
    },
  };
}

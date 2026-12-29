import { describe, expect, it } from "vitest";

import type { PostDetail } from "@/domain/post/post";
import type { UserProfile } from "@/domain/user/user";
import { toUserRef } from "@/domain/user/user";

import { postJsonLd, profileJsonLd, serializeJsonLd, websiteJsonLd, type JsonLd } from "./json-ld";

const HOSTILE = `</script><script>alert(1)</script> & "quotes" \u2028 <!--`;

const post: PostDetail = {
  id: 7,
  author: toUserRef("erikah"),
  permlink: "almost-winter",
  url: "/@erikah/almost-winter",
  title: "Almost Winter",
  excerpt: "Snow.",
  thumbnailUrl: "https://images.hive.blog/p/abc",
  video: null,
  community: null,
  topic: null,
  createdAt: "2026-12-21T12:00:00.000Z",
  replyCount: 2,
  likeCount: 3,
  payout: { paidOut: false, milliHbd: 1200 },
  mobileMedia: "image",
  bodyHtml: "<p>Snow.</p>",
  tags: [{ tag: "photography", url: "/t/photography" }],
  editedAt: null,
  visibility: { hidden: false, reasons: [] },
  payoutDaysLeft: 6,
  asOf: "2026-12-22T12:00:00.000Z",
};

const parsed = (data: JsonLd) => JSON.parse(serializeJsonLd(data)) as Record<string, unknown>;

describe("JSON-LD escaping", () => {
  it("never lets user text close the script or open a tag, and stays the same JSON", () => {
    const data = { "@context": "https://schema.org", headline: HOSTILE };
    const text = serializeJsonLd(data);
    expect(text).not.toMatch(/[<>&\u2028\u2029]/);
    expect(text).toContain("\\u003c/script\\u003e");
    expect(JSON.parse(text)).toEqual(data);
  });
});

describe("JSON-LD builders", () => {
  it("describes the site and its search on the home page", () => {
    const site = parsed(websiteJsonLd());
    expect(site).toMatchObject({ "@type": "WebSite", name: "HiveBR", url: "https://hivebr.app/" });
    expect(site.potentialAction).toMatchObject({
      "@type": "SearchAction",
      target: { urlTemplate: "https://hivebr.app/search?q={search_term_string}" },
      "query-input": "required name=search_term_string",
    });
  });

  it("describes a post as a discussion posting with its author, dates, image and counts, never its payout", () => {
    const data = parsed(postJsonLd(post));
    expect(data).toMatchObject({
      "@context": "https://schema.org",
      "@type": "DiscussionForumPosting",
      url: "https://hivebr.app/@erikah/almost-winter",
      headline: "Almost Winter",
      datePublished: "2026-12-21T12:00:00.000Z",
      dateModified: "2026-12-21T12:00:00.000Z",
      image: "https://images.hive.blog/p/abc",
      author: { "@type": "Person", name: "erikah", url: "https://hivebr.app/@erikah" },
      commentCount: 2,
      keywords: "photography",
    });
    expect(data.interactionStatistic).toEqual([
      { "@type": "InteractionCounter", interactionType: "https://schema.org/CommentAction", userInteractionCount: 2 },
      { "@type": "InteractionCounter", interactionType: "https://schema.org/LikeAction", userInteractionCount: 3 },
    ]);
    expect(JSON.stringify(data)).not.toMatch(/payout|rating|offers|price/i);
    expect(data).not.toHaveProperty("video");
  });

  it("uses the edit time as dateModified", () => {
    expect(parsed(postJsonLd({ ...post, editedAt: "2026-12-22T08:00:00.000Z" })).dateModified).toBe("2026-12-22T08:00:00.000Z");
  });

  it("adds breadcrumbs for a post in a community", () => {
    const community = { name: "hive-123456", title: "Photo Club", url: "/c/hive-123456", avatarUrl: "https://images.hive.blog/u/hive-123456/avatar" };
    const graph = parsed(postJsonLd({ ...post, community }))["@graph"] as Record<string, unknown>[];
    expect(graph[0]["@type"]).toBe("DiscussionForumPosting");
    expect(graph[1]).toMatchObject({
      "@type": "BreadcrumbList",
      itemListElement: [
        { position: 1, name: "HiveBR", item: "https://hivebr.app/" },
        { position: 2, name: "Photo Club", item: "https://hivebr.app/c/hive-123456" },
        { position: 3, name: "Almost Winter", item: "https://hivebr.app/@erikah/almost-winter" },
      ],
    });
  });

  it("adds a VideoObject only when the lead video has a still and a player URL", () => {
    const youtube = { provider: "youtube" as const, id: "dQw4w9WgXcQ", url: "https://youtu.be/dQw4w9WgXcQ", name: "YouTube" };
    const video = parsed(postJsonLd({ ...post, video: youtube })).video as Record<string, unknown>;
    expect(video).toMatchObject({
      "@type": "VideoObject",
      name: "Almost Winter",
      thumbnailUrl: "https://images.hive.blog/p/abc",
      uploadDate: "2026-12-21T12:00:00.000Z",
    });
    expect(String(video.embedUrl)).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(parsed(postJsonLd({ ...post, video: youtube, thumbnailUrl: null }))).not.toHaveProperty("video");
    expect(parsed(postJsonLd({ ...post, video: { ...youtube, id: "not a video" } }))).not.toHaveProperty("video");
  });

  it("escapes a hostile title and excerpt inside the posting", () => {
    const text = serializeJsonLd(postJsonLd({ ...post, title: HOSTILE, excerpt: HOSTILE }));
    expect(text).not.toContain("</script>");
    expect(text).not.toContain("<!--");
    expect((JSON.parse(text) as { headline: string }).headline).toBe(HOSTILE);
  });

  it("describes a profile as a ProfilePage about a Person", () => {
    const profile: UserProfile = {
      name: "alice",
      displayName: "Alice",
      avatarUrl: "https://images.hive.blog/u/alice/avatar/small",
      profileUrl: "/@alice",
      reputation: 60,
      about: "Photographer",
      coverUrl: null,
      location: null,
      website: { href: "https://alice.example/", label: "alice.example" },
      joinedAt: "2020-01-01T00:00:00.000Z",
      followers: 10,
      following: 4,
      postCount: 12,
      ownHp: null,
    };
    expect(parsed(profileJsonLd(profile))).toMatchObject({
      "@type": "ProfilePage",
      url: "https://hivebr.app/@alice",
      mainEntity: {
        "@type": "Person",
        name: "Alice",
        alternateName: "@alice",
        url: "https://hivebr.app/@alice",
        description: "Photographer",
        sameAs: ["https://alice.example/"],
        interactionStatistic: { interactionType: "https://schema.org/FollowAction", userInteractionCount: 10 },
        agentInteractionStatistic: { userInteractionCount: 4 },
      },
    });
  });
});

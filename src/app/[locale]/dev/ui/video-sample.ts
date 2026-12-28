import "server-only";

import { routes } from "@/config/routes";
import { toCommunityRef } from "@/domain/community/community";
import { renderBody } from "@/domain/content/content-renderer";
import { proxiedImageUrl } from "@/domain/media/media";
import type { PostDetail, PostSummary } from "@/domain/post/post";
import { postVideoOf } from "@/domain/post/post-video";
import { toTopicRef } from "@/domain/post/topic";
import { toUserRef } from "@/domain/user/user";

/**
 * Real video posts as Hive's API listed them on 2026-12-25 (3Speak's community, trending), plus one
 * YouTube post, for the /dev/ui/videos and /dev/ui/watch checks of the Videos grid and the watch page
 * without our database: fixture data (account names, titles, a body), not UI text. Nothing plays
 * until a press on the watch page.
 */
export const VIDEO_SAMPLE_NOW = "2026-12-25T15:00:00.000Z";

const THREESPEAK = toCommunityRef("hive-181335", "Threespeak");

const SAMPLES = [
  ["dylanhobalart", "music-track-christmas-2026-776", "https://play.3speak.tv/embed?v=dylanhobalart/d3fe6rze", "Music Track~ Christmas 2026 🎄🕊️❤️🎶", "https://images.3speak.tv/images/1798208957835-d93d3bfc986b0602.webp", "2026-12-25T14:29:18Z", 2, 14],
  ["cahlen", "christmas-songs-960", "https://play.3speak.tv/embed?v=cahlen/lqxc3mvh", "Christmas Songs", "https://images.3speak.tv/images/1798145790350-6ede3b5b8de482ce.webp", "2026-12-24T20:56:30Z", 8, 31],
  ["rzc24-nftbbg", "from-chaos-to-shalom-423", "https://play.3speak.tv/embed?v=rzc24-nftbbg/ceegn826", "From Chaos to Shalom", "https://images.3speak.tv/images/1798193002079-8097651cf596f959.webp", "2026-12-25T10:03:21Z", 3, 9],
  ["achim03", "hive-swapcom---new-l2-proto-597", "https://play.3speak.tv/embed?v=achim03/cqfeaw7a", "Hive-Swap.com - New L2 protocol on the hive blockchain", "https://images.hive.blog/DQmVocHtY4zHQtJmUqKFD6Tvjk6kxxtL1N7K826S9xMYUNp/image", "2026-12-22T17:38:48Z", 12, 1240],
  ["natureoflive", "the-horizon-924", "https://play.3speak.tv/embed?v=natureoflive/sefbno24", "The Horizon", "https://images.3speak.tv/images/1798134351627-d9ff26fbbaf88127.webp", "2026-12-24T17:45:51Z", 5, 6],
  ["worldhelper", "stolen-pentakill-5k-612", "https://play.3speak.tv/embed?v=worldhelper/5zj3ay9b", "Stolen Pentakill (5K)", "https://images.3speak.tv/images/1798102606550-09f57a3e752bd5f0.webp", "2026-12-24T09:38:54Z", 1, 4],
  ["lordbutterfly", "buying-some-3sp-tokens-on-m-110", "https://play.3speak.tv/embed?v=lordbutterfly/46jlqsp9", "Buying some 3SP tokens on Magi with USDC from Metamask, trying out the new 3Speak frontend that Tibfox designed end to end", "https://images.hive.blog/DQmQiAZiuepxMw2V8irDGWvvHAGsqSU7AvnFyTNKNqAk2Eo/image", "2026-12-22T23:27:51Z", 0, 2],
  ["mrbuwan1616", "goat-funny-493", "https://play.3speak.tv/embed?v=mrbuwan1616/kf3y0gg2", "Goat funny", "https://images.3speak.tv/images/1798167779126-4e49e9d63f1be14c.webp", "2026-12-25T03:03:00Z", 4, 11],
  ["shiftrox", "enpt-br-morimens-mundus-sev-81", "https://www.youtube.com/watch?v=yUeSDgCqxl0", "[EN/PT-BR] Morimens: Mundus Severance", null, "2026-12-22T22:37:12Z", 4, 7],
] as const;

export const VIDEO_SAMPLES: PostSummary[] = SAMPLES.flatMap(([author, permlink, embed, title, still, createdAt, replies, likes], index): PostSummary[] => {
  const lead = postVideoOf(embed);
  if (!lead) return [];
  const image = still ?? lead.still;
  return [
    {
      id: 9300 + index,
      author: toUserRef(author),
      permlink,
      url: routes.post(author, permlink),
      title,
      excerpt: "",
      thumbnailUrl: image === null ? null : proxiedImageUrl(image),
      video: lead.video,
      community: lead.video.provider === "3speak" ? THREESPEAK : null,
      topic: lead.video.provider === "3speak" ? null : toTopicRef("gaming"),
      createdAt: new Date(createdAt).toISOString(),
      replyCount: replies,
      likeCount: likes,
      payout: { paidOut: false, milliHbd: 0 },
      mobileMedia: "image",
      reblogCount: 0,
    },
  ];
});

/** A card with no still (the muted panel), for the catalogue. */
export const VIDEO_SAMPLE_NO_STILL: PostSummary = { ...VIDEO_SAMPLES[0], id: 9399, thumbnailUrl: null, title: "Untitled clip" };

const CAHLEN_BODY =
  "https://play.3speak.tv/embed?v=cahlen/lqxc3mvh\n\nIt's Christmas Eve and I figured it was a good time to learn a few festive tunes on the Penny Whistle. \n\n---\n\nDONATE: https://cahlen.org/gift\nCONTACT: https://cahlen.org/contact\nSUBSCRIBE: https://cahlen.org/subscribe\nGEAR LIST: https://cahlen.org/gear\nNOTICE: https://cahlen.org/notice\n\nThe songs, in order: Silent Night, O Come All Ye Faithful, The First Noel, Joy to the World, We Wish You a Merry Christmas, and an old Irish air my grandfather used to play on the same kind of whistle.\n\nI am still learning the high notes, so be kind!\n\n---\n▶ [Watch on 3speak.tv](https://3speak.tv/@cahlen/christmas-songs-960)\n\n[![](https://3speak.tv/banners/cahlen.png)](https://3speak.tv/user/cahlen)";

/** A watch page's post, its body rendered by the one renderer as the mapper does for a watch page. */
export const WATCH_SAMPLE: PostDetail = {
  ...VIDEO_SAMPLES[1],
  authorReputation: 68,
  bodyHtml: renderBody(CAHLEN_BODY, { variant: "post", withoutLeadVideo: true }),
  tags: ["music", "art", "christmas", "culture"].map(toTopicRef),
  editedAt: null,
  visibility: { hidden: false, reasons: [] },
  payoutDaysLeft: 6,
  asOf: VIDEO_SAMPLE_NOW,
};

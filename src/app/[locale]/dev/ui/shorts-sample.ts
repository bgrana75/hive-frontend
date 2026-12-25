import { routes } from "@/config/routes";
import { proxiedImageUrl } from "@/domain/media/media";
import { postVideoOf } from "@/domain/post/post-video";
import { toUserRef } from "@/domain/user/user";
import type { ShortsPage, ShortVideo } from "@/domain/video/short";

/**
 * Six real shorts as 3Speak listed them on 2026-12-24 (src/server/threespeak/samples), for the
 * /dev/ui/shorts check of the Shorts view without our database: fixture data (account names, user
 * captions), not UI text. Only the short on screen and the next load a player from 3Speak.
 */
const SAMPLES = [
  ["dilshadi4", "church-on-fireee-lol-239", "dilshadi4/5u3xu7ku", "Church on fireee lol. Enjoy with belief and values.", "https://images.3speak.tv/images/1798139061469-87c6975a8df5bea3.webp"],
  ["roswelborges", "snap-1798132751027", "roswelborges/2yt01xjn", "When the dance and cultural purity of a legacy make us dance!", "https://images.hive.blog/DQmYKwjW1pKCb247JwWhp55HGg9aMnToBwgy8WV3QXCMMsy/video-thumbnail-1798132689727.jpg"],
  ["storicious", "wave-33c89bc5825ca7fa", "storicious/jfe4kjjb", "Christmas on our side - Pakistan - of the world.", "https://i.ecency.com/DQmXAzBP5k5oLc6H5ambu1tKjwoVgfJS1R2kzGJHiAV6VeF/thumbnail_3.jpg"],
  ["natureoflive", "bulan-purnama-bersinar-412", "natureoflive/51wtebp3", "Bulan purnama bersinar", "https://images.3speak.tv/images/1798128723248-1ab90e2d3dce0bfe.webp"],
  ["hive-116692", "los-4-reyes-infames-esp-c3a3e45fbe10c", "hive-116692/klcjw5bp", "LOS 4 REYES INFAMES", "https://i.ecency.com/DQmU1dd8Zqd4mQWGR2CNThsyypagEPggDS1YnaYNZdfo3fh/auto_thumbnail.jpg"],
  ["natureoflive", "work-without-having-to-brin-58", "natureoflive/wq9iewwq", "Work without having to bring down others", "https://images.3speak.tv/images/1798111478115-9462e9f9ff0d2d5f.webp"],
] as const;

export const SHORTS_SAMPLE_PAGE: ShortsPage = {
  asOf: "2026-12-24T21:00:00.000Z",
  nextCursor: null,
  shorts: SAMPLES.flatMap(([author, permlink, asset, caption, still], index): ShortVideo[] => {
    const lead = postVideoOf(`https://play.3speak.tv/embed?v=${asset}`);
    if (!lead) return [];
    const post = author === "hive-116692";
    return [
      {
        id: 9100 + index,
        author: toUserRef(author),
        permlink,
        url: post ? routes.post(author, permlink) : routes.snap(author, permlink),
        kind: post ? "post" : "snap",
        title: post ? caption : "",
        caption,
        video: lead.video,
        stillUrl: proxiedImageUrl(still),
        createdAt: "2026-12-24T18:00:00.000Z",
        replyCount: index,
        likeCount: 3 + index,
        payout: { paidOut: false, milliHbd: 120 * index },
        ...(post ? { reblogCount: 1 } : {}),
      },
    ];
  }),
};

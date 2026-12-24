import { describe, expect, it } from "vitest";

import { toShortVideo } from "./short.data";

type Row = Parameters<typeof toShortVideo>[0];

const asOf = new Date("2026-12-24T12:00:00Z");
const row: Row = {
  id: 7,
  author: "dilshadi4",
  permlink: "church-on-fireee-lol-239",
  kind: "SNAP",
  title: "",
  body: "## Church on fireee lol\n\nhttps://play.3speak.tv/embed?v=dilshadi4/5u3xu7ku\n\nEnjoy with belief and values.\n\n---\n▶ [Watch on 3speak.tv](https://3speak.tv/shorts?v=dilshadi4/church-on-fireee-lol-239)",
  image: null,
  created_at: new Date("2026-12-24T10:00:00Z"),
  reply_count: 2,
  like_count: BigInt(3),
  pending_payout_hbd: BigInt(1500),
  payout_hbd: BigInt(0),
  reblog_count: null,
};
const media = { asset: "dilshadi4/5u3xu7ku", thumbnail: "https://media.3speak.tv/thumb.jpg" };

describe("toShortVideo", () => {
  it("links the Hive post and plays the asset", () => {
    const short = toShortVideo(row, media, asOf);
    expect(short).toMatchObject({
      id: 7,
      author: { name: "dilshadi4" },
      permlink: "church-on-fireee-lol-239",
      url: "/@dilshadi4/church-on-fireee-lol-239",
      kind: "snap",
      video: { provider: "3speak", id: "dilshadi4/5u3xu7ku", name: "3Speak" },
      replyCount: 2,
      likeCount: 3,
      payout: { paidOut: false, milliHbd: 1500 },
    });
    // The still goes through the image proxy, like every picture.
    expect(short?.stillUrl).toMatch(/^https:\/\/images\.hive\.blog\/p\//);
    expect(short).not.toHaveProperty("reblogCount");
  });

  it("captions with the text alone: no player link, no 3Speak trailer", () => {
    const caption = toShortVideo(row, media, asOf)?.caption ?? "";
    expect(caption).toContain("Church on fireee lol");
    expect(caption).toContain("Enjoy with belief and values.");
    expect(caption).not.toMatch(/play\.3speak|Watch on|https?:/);
  });

  it("titles a root post and counts its reblogs", () => {
    const short = toShortVideo({ ...row, kind: "POST", title: " A title ", reblog_count: 4 }, media, asOf);
    expect(short).toMatchObject({ kind: "post", title: "A title", reblogCount: 4 });
  });

  it("refuses an asset the player would not take", () => {
    expect(toShortVideo(row, { asset: "bad asset/x y", thumbnail: null }, asOf)).toBeNull();
  });
});

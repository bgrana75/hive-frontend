import { describe, expect, it } from "vitest";

import { toSnapDetail, toSnapSummary } from "./snap.data";

type Row = Parameters<typeof toSnapDetail>[0];

const created = new Date("2026-12-23T03:52:37Z");
const asOf = new Date("2026-12-23T10:00:00Z");
const render = (body: string) => `<p>${body}</p>`;

const row: Row = {
  id: 7,
  author: "battleground4455",
  permlink: "wave-20261223t103438210z",
  parent_author: "ecency.waves",
  body: "Have a lovely Wednesday. Good morning. \n#ecency #waves",
  image: null,
  created_at: created,
  reply_count: 3,
  like_count: BigInt(12),
  pending_payout_hbd: BigInt(30),
  payout_hbd: BigInt(0),
  tags: ["ecency", "waves"],
  edited_at: null,
  moderation: 0,
  deleted: false,
};

describe("toSnapSummary", () => {
  it("maps a mirror row to the timeline DTO: source app, displayed body rendered, counts", () => {
    expect(toSnapSummary(row, asOf, render)).toEqual({
      id: 7,
      author: {
        name: "battleground4455",
        avatarUrl: "https://images.hive.blog/u/battleground4455/avatar/small",
        profileUrl: "/@battleground4455",
      },
      permlink: "wave-20261223t103438210z",
      url: "/@battleground4455/wave-20261223t103438210z",
      source: { container: "ecency.waves", app: "Waves" },
      createdAt: created.toISOString(),
      bodyHtml: "<p>Have a lovely Wednesday. Good morning.</p>",
      replyCount: 3,
      likeCount: 12,
      payout: { paidOut: false, milliHbd: 30 },
    });
  });
});

describe("a snap that leads with a video", () => {
  it("gives the renderer the stored thumbnail as the video's still, through the real renderer", async () => {
    const { renderBody } = await import("@/domain/content/content-renderer");
    const real = (body: string, extras?: { leadStill?: string | null }) => renderBody(body, { variant: "comment", ...extras });
    // A Skatehive snap as its app writes it (2026-12): the video in an iframe, its thumbnail in json_metadata.image.
    const skatehive = {
      ...row,
      parent_author: "peak.snaps",
      body: 'Flip for restart\n<iframe src="https://ipfs.skatehive.app/ipfs/bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme" width="100%"></iframe>',
      image: "https://ipfs.skatehive.app/ipfs/bafybeifdly3arizw7a2c5henaykqjq3kho43umuypdxntlhtlhuot7vvlq",
    };
    const html = toSnapSummary(skatehive, asOf, real).bodyHtml;
    expect(html).toMatch(/<a [^>]*data-embed="video"[^>]*><img [^>]*class="hc-embed-thumb hc-embed-thumb-whole"/);
    expect(html).toContain('src="https://images.hive.blog/p/');
    // No stored image: the dark box, as before.
    expect(toSnapSummary({ ...skatehive, image: null }, asOf, real).bodyHtml).not.toContain("<img");
  });
});

describe("toSnapDetail", () => {
  it("adds visibility, the edit time and an excerpt for link previews", () => {
    const detail = toSnapDetail({ ...row, edited_at: new Date("2026-12-23T05:00:00Z") }, asOf, render);
    expect(detail.visibility).toEqual({ hidden: false, reasons: [] });
    expect(detail.editedAt).toBe("2026-12-23T05:00:00.000Z");
    expect(detail.excerpt).toBe("Have a lovely Wednesday. Good morning.");
    expect(detail.asOf).toBe(asOf.toISOString());
  });

  it("collapses a moderated or NSFW snap behind its notice", () => {
    expect(toSnapDetail({ ...row, moderation: 8 }, asOf, render).visibility).toEqual({ hidden: true, reasons: ["lowReputation"] });
    expect(toSnapDetail({ ...row, tags: ["nsfw"] }, asOf, render).visibility.reasons).toEqual(["nsfw"]);
  });
});

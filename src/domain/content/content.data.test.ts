import { describe, expect, it } from "vitest";

import { AUTHOR_SCAN_BUDGET, nextBeforeId, toContentRecord } from "./content.data";

type Row = Parameters<typeof toContentRecord>[0];

/** A root post as hafsql.comments_table returns it (shape taken from a real row, 2026-12-19). */
const post: Row = {
  id: 137985005,
  author: "emreal",
  permlink: "not-all-that-comes-will",
  parent_author: "",
  parent_permlink: "hive-170798",
  title: "Not all that comes will stay",
  body: "![](https://i.ecency.com/a.jpg)\n\nSome words here.\u0000",
  category: "hive-170798",
  tags: ["hive-170798", "CreativeNonFiction", "writing"],
  metadata: { app: "ecency/4.0.3-mobile", image: ["https://i.ecency.com/a.jpg"] },
  created: new Date("2026-12-19T23:50:00Z"),
  last_edited: null,
  deleted: false,
  pending_payout_value: "1.316",
  payout: "0.000",
};

describe("toContentRecord", () => {
  it("maps a root post", () => {
    expect(toContentRecord(post)).toEqual({
      kind: "POST",
      author: "emreal",
      permlink: "not-all-that-comes-will",
      sourceId: 137985005,
      parentAuthor: null,
      parentPermlink: null,
      title: "Not all that comes will stay",
      body: "![](https://i.ecency.com/a.jpg)\n\nSome words here.",
      excerpt: "Some words here.",
      category: "hive-170798",
      community: "hive-170798",
      tags: ["creativenonfiction", "writing"],
      snapCommunity: null,
      // Five words are too few to tell.
      language: "und",
      app: "ecency/4.0.3-mobile",
      appName: "ecency",
      images: ["https://i.ecency.com/a.jpg"],
      videoEmbed: "",
      crossPost: null,
      imageCount: 1,
      wordCount: 3,
      bodyFingerprint: expect.stringMatching(/^[0-9a-f]{16}$/),
      titleFingerprint: "not all that comes will stay",
      createdAt: post.created,
      editedAt: null,
      deleted: false,
      pendingPayoutHbd: BigInt(1316),
      payoutHbd: BigInt(0),
    });
  });

  it("maps a snap: keeps the container, drops the title", () => {
    const record = toContentRecord({
      ...post,
      parent_author: "peak.snaps",
      parent_permlink: "snap-container-2026-12-19",
      title: "",
      category: "hive-124838",
    });
    expect(record).toMatchObject({
      kind: "SNAP",
      parentAuthor: "peak.snaps",
      parentPermlink: "snap-container-2026-12-19",
      title: "",
      community: "hive-124838",
      snapCommunity: "hive-170798",
    });
  });

  it("stores the community a snap's tags name, or \"\" when they name none", () => {
    // Snapie / HiveSnaps write the community first, then "snaps" (real metadata, 2026-12-23).
    const snap = { ...post, parent_author: "peak.snaps", title: "", category: "hive-124838" };
    expect(toContentRecord({ ...snap, tags: ["hive-178315", "snaps"] })?.snapCommunity).toBe("hive-178315");
    expect(toContentRecord({ ...snap, tags: ["hivesuite", "hive-185924"] })?.snapCommunity).toBe("hive-185924");
    expect(toContentRecord({ ...snap, tags: ["ecency", "waves"] })?.snapCommunity).toBe("");
    expect(toContentRecord({ ...snap, tags: null })?.snapCommunity).toBe("");
  });

  it("detects the language from the title and body (a snap's body only)", () => {
    const body =
      "Hoje fui ao mercado com a minha mãe e compramos frutas para a semana. Não estava muito cheio, então foi rápido e ainda deu tempo de tomar um café.";
    expect(toContentRecord({ ...post, body })?.language).toBe("pt");
    expect(toContentRecord({ ...post, parent_author: "peak.snaps", title: "The title is ignored for a snap", body })?.language).toBe("pt");
  });

  it("stores the video the body leads with, and leaves the 3Speak footer out of the excerpt", () => {
    const body = "https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef\n\nRelíquia\n\n---\n▶ [Watch on 3speak.tv](https://3speak.tv/@vitorinov1deos/relquia-78)";
    const record = toContentRecord({ ...post, body });
    expect(record?.videoEmbed).toBe("https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef");
    expect(record?.excerpt).toBe("Relíquia");
  });

  it("returns null for an ordinary reply", () => {
    expect(toContentRecord({ ...post, parent_author: "alice" })).toBeNull();
  });

  it("tolerates null text columns and odd metadata", () => {
    expect(
      toContentRecord({ ...post, title: null, body: null, category: null, tags: null, metadata: "not json" }),
    ).toMatchObject({ title: "", body: "", category: "", community: null, tags: [], app: null, images: [] });
  });
});

describe("nextBeforeId", () => {
  const matches = [{ id: 30 }, { id: 20 }, { id: 10 }];
  it("continues after the last item shown when there are more matches", () => {
    expect(nextBeforeId(matches, undefined, 2)).toBe(20);
  });
  it("continues below the scanned window when the scan budget ran out", () => {
    expect(nextBeforeId(matches.slice(0, 1), { scanned: String(AUTHOR_SCAN_BUDGET), scanned_to: 5 }, 2)).toBe(5);
    expect(nextBeforeId([], { scanned: String(AUTHOR_SCAN_BUDGET), scanned_to: 5 }, 2)).toBe(5);
  });
  it("ends when the author's comments did", () => {
    expect(nextBeforeId(matches.slice(0, 1), { scanned: "120", scanned_to: 5 }, 2)).toBeNull();
    expect(nextBeforeId(matches.slice(0, 2), undefined, 2)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { hivePostOf, reachesBefore, shortKeyOf, shortKeysOf, type ListedShort } from "./short";

const listed = (overrides: Partial<ListedShort> = {}): ListedShort => ({
  owner: "dilshadi4",
  permlink: "5u3xu7ku",
  embedUrl: "@dilshadi4/church-on-fireee-lol-239",
  createdAt: new Date("2026-12-24T10:00:00Z"),
  thumbnailUrl: "https://media.3speak.tv/thumb.jpg",
  tags: ["hive-181335"],
  ...overrides,
});

describe("a short's two identities", () => {
  it("reads the Hive post from embed_url (@author/hivePermlink)", () => {
    expect(hivePostOf("@dilshadi4/church-on-fireee-lol-239")).toEqual({ author: "dilshadi4", permlink: "church-on-fireee-lol-239" });
    expect(hivePostOf(" @abc-d.efg/x-1 ")).toEqual({ author: "abc-d.efg", permlink: "x-1" });
  });

  it("finds no Hive post in a missing or malformed embed_url", () => {
    for (const value of [null, "", "dilshadi4/x", "@dilshadi4", "@Bad Name/x", "@ab/x/y", "https://3speak.tv/watch?v=a/b", "@dilshadi4/UPPER"]) {
      expect(hivePostOf(value)).toBeNull();
    }
  });

  it("keys a short by its Hive post and plays its asset (owner/permlink), which differ", () => {
    expect(shortKeyOf(listed())).toEqual({
      author: "dilshadi4",
      permlink: "church-on-fireee-lol-239",
      asset: "dilshadi4/5u3xu7ku",
      thumbnail: "https://media.3speak.tv/thumb.jpg",
    });
  });

  it("leaves out a short with no Hive post, a malformed asset, or the NSFW tag", () => {
    expect(shortKeyOf(listed({ embedUrl: null }))).toBeNull();
    expect(shortKeyOf(listed({ owner: "Not An Account" }))).toBeNull();
    expect(shortKeyOf(listed({ permlink: "../x" }))).toBeNull();
    expect(shortKeyOf(listed({ tags: ["#NSFW"] }))).toBeNull();
  });

  it("keeps the still only as an https URL", () => {
    expect(shortKeyOf(listed({ thumbnailUrl: "http://example.com/a.jpg" }))?.thumbnail).toBeNull();
    expect(shortKeyOf(listed({ thumbnailUrl: null }))?.thumbnail).toBeNull();
  });
});

describe("shortKeysOf", () => {
  it("keeps each Hive post once, the first listed, in order", () => {
    const keys = shortKeysOf([
      listed({ permlink: "first111" }),
      listed({ owner: "other", permlink: "zzz", embedUrl: "@other/post" }),
      listed({ permlink: "again222" }),
      listed({ embedUrl: null }),
    ]);
    expect(keys.map(({ asset }) => asset)).toEqual(["dilshadi4/first111", "other/zzz"]);
  });
});

describe("reachesBefore", () => {
  it("says to read on while the page's last short is still inside the window", () => {
    const since = new Date("2026-12-20T00:00:00Z");
    expect(reachesBefore([listed({ createdAt: new Date("2026-12-21T00:00:00Z") })], since)).toBe(true);
    expect(reachesBefore([listed({ createdAt: new Date("2026-12-19T00:00:00Z") })], since)).toBe(false);
    expect(reachesBefore([], since)).toBe(false);
  });
});

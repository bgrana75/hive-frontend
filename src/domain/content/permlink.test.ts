import { describe, expect, it } from "vitest";

import { isNewPermlink, MAX_PERMLINK_LENGTH, postPermlink, replyPermlink, slugify } from "./permlink";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const fixed = () => 0.5; // "s" from the alphabet
const TIME = NOW.getTime().toString(36);

describe("permlink generation (the one home)", () => {
  it("slugifies any text: lower case, accents dropped, single hyphens, trimmed", () => {
    expect(slugify("  Olá, Mundo! Ça va?  ")).toBe("ola-mundo-ca-va");
    expect(slugify("hive.blog__user")).toBe("hive-blog-user");
    expect(slugify("🐝🐝")).toBe("");
  });

  it("names a reply after its parent author, with a time and random suffix", () => {
    expect(replyPermlink("alice", NOW, fixed)).toBe(`re-alice-${TIME}ssss`);
    expect(replyPermlink("hive.dev", NOW, fixed)).toBe(`re-hive-dev-${TIME}ssss`);
    expect(isNewPermlink(replyPermlink("some.user-name", NOW))).toBe(true);
  });

  it("never repeats within the same millisecond (random part) and changes with time", () => {
    const seen = new Set(Array.from({ length: 200 }, () => replyPermlink("alice", NOW)));
    expect(seen.size).toBeGreaterThan(195);
    expect(replyPermlink("alice", new Date(NOW.getTime() + 1), fixed)).not.toBe(replyPermlink("alice", NOW, fixed));
  });

  it("builds a post permlink from its title, and from the suffix alone for titles without letters", () => {
    expect(postPermlink("My First Post", NOW, fixed)).toBe(`my-first-post-${TIME}ssss`);
    expect(postPermlink("!!!", NOW, fixed)).toBe(`${TIME}ssss`);
    const long = postPermlink("word ".repeat(100), NOW, fixed);
    expect(long.length).toBeLessThanOrEqual(MAX_PERMLINK_LENGTH);
    expect(isNewPermlink(long)).toBe(true);
  });

  it("accepts only permlinks this app may write: lower case, digits, hyphens, at most 255", () => {
    expect(isNewPermlink("re-alice-abc123")).toBe(true);
    for (const bad of ["", "-leading", "Upper", "has.dot", "under_score", "space here", "a".repeat(256)]) {
      expect(isNewPermlink(bad)).toBe(false);
    }
  });
});

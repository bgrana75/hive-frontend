import { describe, expect, it } from "vitest";

import { isBrowserReadTarget, readsInBrowser, renderModeOf, type RenderFacts } from "./render-mode";

const post = { kind: "post", author: "alice", permlink: "a" } as const;
const anonymous: RenderFacts = { enabled: true, requester: "anonymous", target: post, read: true };

describe("renderModeOf", () => {
  it("gives an anonymous page load of a post the mirror does not hold the shell, a held one the server page", () => {
    expect(renderModeOf({ ...anonymous, document: true, mirrored: false })).toBe("shell");
    expect(renderModeOf({ ...anonymous, document: true, mirrored: true })).toBe("server");
  });

  it("never gives the shell to signed-in readers, search engines, client navigations, other pages or with the switch off", () => {
    for (const facts of [
      { ...anonymous, requester: "signed-in" as const },
      { ...anonymous, requester: "crawler" as const },
      { ...anonymous, enabled: false },
      { ...anonymous, target: { kind: "community", name: "hive-1" } as const },
    ]) {
      expect(renderModeOf({ ...facts, document: true, mirrored: false })).toBe("server");
    }
    expect(renderModeOf({ ...anonymous, document: false, mirrored: false })).toBe("server");
  });
});

describe("profiles", () => {
  const profile = { ...anonymous, target: { kind: "account", name: "alice" } as const };
  it("gives the shell to a profile the mirror does not know, the server page (header read in the browser) to one it knows", () => {
    expect(renderModeOf({ ...profile, document: true, mirrored: false })).toBe("shell");
    expect(renderModeOf({ ...profile, document: true, mirrored: true })).toBe("server");
    expect(readsInBrowser(profile)).toBe(true);
  });

  it("marks every other section without a shell (its page renders the browser views)", () => {
    for (const section of ["snaps", "comments", "likes", "communities", "governance", "wallet", "followers", "following"]) {
      const facts = { ...anonymous, target: { kind: "account", name: "alice", section } as const };
      expect(readsInBrowser(facts)).toBe(true);
      expect(renderModeOf({ ...facts, document: true, mirrored: false })).toBe("server");
    }
    expect(isBrowserReadTarget({ kind: "community", name: "hive-1" })).toBe(false);
  });
});

describe("readsInBrowser", () => {
  it("marks anonymous reads (GET) of posts, held by the mirror or not, client navigations included", () => {
    expect(readsInBrowser(anonymous)).toBe(true);
    expect(readsInBrowser({ ...anonymous, read: false })).toBe(false);
    expect(readsInBrowser({ ...anonymous, requester: "crawler" })).toBe(false);
    expect(isBrowserReadTarget(null)).toBe(false);
  });
});

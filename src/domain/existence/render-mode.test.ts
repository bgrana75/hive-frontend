import { describe, expect, it } from "vitest";

import { isBrowserReadTarget, mayReadInBrowser, readsInBrowser, renderModeOf, type RenderFacts } from "./render-mode";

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
      { ...anonymous, target: { kind: "account", name: "alice", section: "comments" } as const },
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
    expect(readsInBrowser({ ...profile, mirrored: true })).toBe(true);
  });

  it("reads the snaps tab in the browser without a shell, and leaves the other sections to the server", () => {
    const snaps = { ...anonymous, target: { kind: "account", name: "alice", section: "snaps" } as const };
    expect(readsInBrowser({ ...snaps, mirrored: false })).toBe(true);
    expect(renderModeOf({ ...snaps, document: true, mirrored: false })).toBe("server");
    expect(isBrowserReadTarget({ kind: "account", name: "alice", section: "wallet" })).toBe(false);
  });
});

describe("readsInBrowser", () => {
  it("marks anonymous reads (GET) of posts the mirror does not hold, client navigations included", () => {
    expect(readsInBrowser({ ...anonymous, mirrored: false })).toBe(true);
    expect(readsInBrowser({ ...anonymous, mirrored: true })).toBe(false);
    expect(mayReadInBrowser({ ...anonymous, read: false })).toBe(false);
    expect(mayReadInBrowser({ ...anonymous, requester: "crawler" })).toBe(false);
    expect(isBrowserReadTarget(null)).toBe(false);
  });
});

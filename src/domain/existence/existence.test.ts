import { describe, expect, it } from "vitest";

import { createExistenceMemo, formVerdict, isDocumentRequest, routeTargetOf, rewritesStayInternal } from "./existence";

describe("routeTargetOf: the entity a public URL names (as the browser sent it)", () => {
  it("reads Hive-style and folder URLs like HIVE_PATH_REWRITES and the route folders", () => {
    expect(routeTargetOf("/@alice")).toEqual({ kind: "account", name: "alice" });
    expect(routeTargetOf("/@alice/snaps")).toEqual({ kind: "account", name: "alice", section: "snaps" });
    expect(routeTargetOf("/@alice/followers")).toEqual({ kind: "account", name: "alice", section: "followers" });
    expect(routeTargetOf("/@alice/my-post")).toEqual({ kind: "post", author: "alice", permlink: "my-post" });
    expect(routeTargetOf("/user/alice/wallet")).toEqual({ kind: "account", name: "alice", section: "wallet" });
    expect(routeTargetOf("/post/alice/my-post")).toEqual({ kind: "post", author: "alice", permlink: "my-post" });
    expect(routeTargetOf("/c/hive-163521")).toEqual({ kind: "community", name: "hive-163521" });
    expect(routeTargetOf("/t/caf%C3%A9")).toEqual({ kind: "topic", tag: "café" });
  });

  it("leaves every other path to the router (unmatched ones are a 404 already)", () => {
    for (const path of ["/", "/snaps", "/@a/b/c", "/user/alice/nope", "/user", "/c", "/t/a/b", "/post/alice"]) {
      expect(routeTargetOf(path), path).toBeNull();
    }
  });
});

describe("formVerdict: what the form alone says, as each page decides", () => {
  it("missing for a form no page can have", () => {
    expect(formVerdict({ kind: "account", name: "ab" })).toBe("missing");
    expect(formVerdict({ kind: "account", name: "this-name-is-too-long" })).toBe("missing");
    expect(formVerdict({ kind: "post", author: "alice", permlink: "has space" })).toBe("missing");
    expect(formVerdict({ kind: "community", name: "notacommunity" })).toBe("missing");
    expect(formVerdict({ kind: "topic", tag: "###" })).toBe("missing");
  });

  it("pass where the page redirects, and for any valid topic (its page always exists)", () => {
    expect(formVerdict({ kind: "account", name: "Alice" })).toBe("pass");
    expect(formVerdict({ kind: "post", author: "Alice", permlink: "x" })).toBe("pass");
    expect(formVerdict({ kind: "community", name: "HIVE-1" })).toBe("pass");
    expect(formVerdict({ kind: "topic", tag: "hive-123" })).toBe("pass");
    expect(formVerdict({ kind: "topic", tag: "Photography" })).toBe("pass");
  });

  it("lookup where only the data can tell", () => {
    expect(formVerdict({ kind: "account", name: "alice" })).toBe("lookup");
    expect(formVerdict({ kind: "post", author: "alice", permlink: "my-post" })).toBe("lookup");
    expect(formVerdict({ kind: "community", name: "hive-1" })).toBe("lookup");
  });
});

describe("createExistenceMemo", () => {
  const limits = { existsTtlMs: { post: 1_000, account: 5_000, community: 1_000, topic: 0 }, missingTtlMs: 100, maxEntries: 2 };

  it("remembers 'exists' for the kind's time and 'missing' briefly", () => {
    const memo = createExistenceMemo(limits);
    memo.set("account:alice", "account", "exists", 0);
    memo.set("post:a/b", "post", "missing", 0);
    expect(memo.get("account:alice", 4_999)).toBe("exists");
    expect(memo.get("post:a/b", 99)).toBe("missing");
    expect(memo.get("post:a/b", 100)).toBeUndefined();
    expect(memo.get("account:alice", 5_000)).toBeUndefined();
  });

  it("drops the oldest entries past its size", () => {
    const memo = createExistenceMemo(limits);
    memo.set("a", "post", "exists", 0);
    memo.set("b", "post", "exists", 0);
    memo.set("c", "post", "exists", 0);
    expect(memo.get("a", 1)).toBeUndefined();
    expect(memo.get("c", 1)).toBe("exists");
  });
});

describe("isDocumentRequest", () => {
  const request = (headers: Record<string, string>, method = "GET") => isDocumentRequest(method, new Headers(headers));

  it("is a browser page load (Sec-Fetch-Dest: document) or a crawler asking for HTML", () => {
    expect(request({ "sec-fetch-dest": "document", accept: "text/html" })).toBe(true);
    expect(request({ accept: "text/html,application/xhtml+xml" })).toBe(true);
    expect(request({ accept: "text/html" }, "HEAD")).toBe(true);
  });

  it("is not a router fetch, a prefetch, an action or an asset", () => {
    expect(request({ "sec-fetch-dest": "empty", accept: "*/*" })).toBe(false);
    expect(request({ rsc: "1", accept: "text/html" })).toBe(false);
    expect(request({ accept: "text/html", "next-action": "x" }, "POST")).toBe(false);
    expect(request({ accept: "*/*" })).toBe(false);
    expect(request({ "sec-fetch-dest": "image" })).toBe(false);
  });
});

describe("rewritesStayInternal", () => {
  it("is false when next start was given a loopback IP (NextURL renames it localhost, so no rewrite matches)", () => {
    expect(rewritesStayInternal("http://127.0.0.1:4020")).toBe(false);
    expect(rewritesStayInternal("http://127.0.1.1:4020")).toBe(false);
    expect(rewritesStayInternal("http://[::1]:4020")).toBe(false);
  });

  it("is true for localhost, a public bind, an unknown origin or none", () => {
    expect(rewritesStayInternal("http://localhost:4020")).toBe(true);
    expect(rewritesStayInternal("http://0.0.0.0:4020")).toBe(true);
    expect(rewritesStayInternal("http://10.0.0.5:4020")).toBe(true);
    expect(rewritesStayInternal("not a url")).toBe(true);
    expect(rewritesStayInternal(undefined)).toBe(true);
  });
});

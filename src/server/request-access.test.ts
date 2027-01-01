import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { chainReadStats, countChainRead, countPageServed, pageServeStats, withExistenceCheck, withRequestAccess } from "./request-access";

describe("the counters in /api/health", () => {
  it("counts Hive API calls by reader class and by read, the existence check apart from the page", () => {
    const before = chainReadStats().anonymous;
    withRequestAccess({ signedIn: false }, () => {
      countChainRead("hiveApi", undefined, "bridge.get_profile");
      withExistenceCheck(() => countChainRead("hiveApi", undefined, "bridge.get_profile"));
    });
    const after = chainReadStats().anonymous;
    expect(after.hiveApi - before.hiveApi).toBe(2);
    expect((after.hiveApiByRead["page bridge.get_profile"] ?? 0) - (before.hiveApiByRead["page bridge.get_profile"] ?? 0)).toBe(1);
    expect((after.hiveApiByRead["existence bridge.get_profile"] ?? 0) - (before.hiveApiByRead["existence bridge.get_profile"] ?? 0)).toBe(1);
  });

  it("counts page requests by kind and by how they were served, returning copies", () => {
    const before = pageServeStats();
    countPageServed("account", "shell");
    countPageServed("post", "browser-view");
    countPageServed("post", "crawler");
    const after = pageServeStats();
    expect(after.account.shell - before.account.shell).toBe(1);
    expect(after.post.browserView - before.post.browserView).toBe(1);
    expect(after.post.server.crawler - before.post.server.crawler).toBe(1);
    after.post.server.crawler = -1;
    expect(pageServeStats().post.server.crawler).not.toBe(-1);
  });
});

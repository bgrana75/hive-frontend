import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { readFollowList, readSubscriptions } from "./account-reads";
import type { HiveApi } from "./hive-api";

const profile = (name: string) => ({
  id: 1,
  name,
  stats: { rank: 0, followers: 1, following: 1 },
  active: "2026-12-23T14:18:00",
  created: "2017-07-21T11:11:57",
  metadata: { profile: { name: name.toUpperCase() } },
  blacklists: [],
  post_count: 1,
  reputation: 60,
});

/** A node that answers from a table of methods, recording what it was asked. */
function fakeApi(answers: Record<string, (params: unknown) => unknown>): HiveApi & { asked: { method: string; params: unknown }[] } {
  const asked: { method: string; params: unknown }[] = [];
  return {
    asked,
    call: async <T,>(method: string, params: unknown, schema: z.ZodType<T>) => {
      asked.push({ method, params });
      return schema.parse(answers[method]!(params));
    },
  };
}

describe("readFollowList", () => {
  it("reads a page of followers with their profiles, in the node's order, and continues from the last name", async () => {
    const names = Array.from({ length: 30 }, (_, i) => `user${String(i).padStart(2, "0")}`);
    const api = fakeApi({
      "condenser_api.get_followers": () => names.map((follower) => ({ follower, following: "alice", what: ["blog"] })),
      "bridge.get_profiles": (params) => (params as { accounts: string[] }).accounts.map(profile).reverse(),
    });
    const page = await readFollowList("alice", "followers", null, api);
    expect(page.users.map((user) => user.name)).toEqual(names);
    expect(page.users[0]?.displayName).toBe("USER00");
    expect(page.nextCursor).toBe("user29");
    expect(api.asked[0]).toEqual({ method: "condenser_api.get_followers", params: ["alice", "", "blog", 30] });
  });

  it("drops the inclusive start row on later pages and ends on a short page", async () => {
    const api = fakeApi({
      "condenser_api.get_following": () => [{ follower: "alice", following: "bob" }, { follower: "alice", following: "carol" }],
      "bridge.get_profiles": (params) => (params as { accounts: string[] }).accounts.map(profile),
    });
    const page = await readFollowList("alice", "following", "bob", api);
    expect(page.users.map((user) => user.name)).toEqual(["carol"]);
    expect(page.nextCursor).toBeNull();
    expect(api.asked[0]?.params).toEqual(["alice", "bob", "blog", 31]);
  });
});

describe("readSubscriptions", () => {
  it("maps the bridge's rows with the role, guests as none", async () => {
    const api = fakeApi({ "bridge.list_all_subscriptions": () => [["hive-1", "One", "admin", ""], ["hive-2", "Two", "guest", ""]] });
    expect(await readSubscriptions("alice", api)).toEqual([
      { community: "hive-1", role: "admin" },
      { community: "hive-2", role: null },
    ]);
  });
});

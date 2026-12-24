import { describe, expect, it, vi } from "vitest";

import { MAX_VIEWER_ACCOUNTS, MAX_VIEWER_MUTE_AUTHORS, MAX_VIEWER_VOTE_TARGETS } from "@/domain/viewer/viewer";

import { createViewerStateClient, type ViewerStateClientDeps } from "./viewer-state-client";

function setup(fetchState: ViewerStateClientDeps["fetchState"]) {
  const timers: (() => void)[] = [];
  const client = createViewerStateClient({ fetchState, schedule: (run) => timers.push(run) });
  return { client, run: () => timers.shift()?.() };
}

describe("the batched viewer-state client", () => {
  it("merges every request in the window into one round trip, without duplicates", async () => {
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async () => ({ votes: { "bob/p": { weight: 100, rshares: 1 } }, follows: { bob: true }, communities: {} }));
    const { client, run } = setup(fetchState);
    const a = client.request({ votes: [{ author: "bob", permlink: "p" }] });
    const b = client.request({ votes: [{ author: "bob", permlink: "p" }], follows: ["bob"] });
    const c = client.request({ communities: ["hive-1"] });
    run();
    const [ra, rb] = await Promise.all([a, b, c]);
    expect(fetchState).toHaveBeenCalledTimes(1);
    expect(fetchState).toHaveBeenCalledWith({ votes: [{ author: "bob", permlink: "p" }], follows: ["bob"], communities: ["hive-1"], saves: [] });
    expect(ra).toEqual(rb);
  });

  it("splits large vote lists by the server's cap", async () => {
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => ({
      votes: Object.fromEntries(query.votes.map(({ author, permlink }) => [`${author}/${permlink}`, null])),
      follows: null,
      communities: null,
    }));
    const { client, run } = setup(fetchState);
    const votes = Array.from({ length: MAX_VIEWER_VOTE_TARGETS + 5 }, (_, i) => ({ author: "bob", permlink: `p${i}` }));
    const pending = client.request({ votes });
    run();
    const state = await pending;
    expect(fetchState).toHaveBeenCalledTimes(2);
    expect(Object.keys(state.votes ?? {})).toHaveLength(MAX_VIEWER_VOTE_TARGETS + 5);
  });

  it("asks which authors are muted only when a caller names some, split by the server's cap and merged", async () => {
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => ({
      votes: null,
      follows: null,
      communities: null,
      ...(query.muted ? { muted: Object.fromEntries(query.muted.map((name) => [name, name === "a0"])) } : {}),
    }));
    const { client, run } = setup(fetchState);
    const names = Array.from({ length: MAX_VIEWER_MUTE_AUTHORS + 3 }, (_, i) => `a${i}`);
    const pending = client.request({ muted: [...names, "a0"] });
    run();
    const state = await pending;
    expect(fetchState).toHaveBeenCalledTimes(2);
    expect(Object.keys(state.muted ?? {})).toHaveLength(MAX_VIEWER_MUTE_AUTHORS + 3);
    expect(state.muted?.a0).toBe(true);
    fetchState.mockClear();
    const plain = client.request({ follows: ["bob"] });
    run();
    await plain;
    expect(fetchState.mock.calls[0][0]).not.toHaveProperty("muted");
  });

  it("asks for the unread notification count only when a caller wants it, in the first request", async () => {
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async () => ({ votes: null, follows: null, communities: null, notifications: 7 }));
    const { client, run } = setup(fetchState);
    const badge = client.request({ notifications: true });
    const card = client.request({ follows: ["bob"] });
    run();
    const [state] = await Promise.all([badge, card]);
    expect(fetchState).toHaveBeenCalledWith({ votes: [], follows: ["bob"], communities: [], saves: [], notifications: true });
    expect(state.notifications).toBe(7);
  });

  it("asks for the content choices only when a caller wants them, in the first request of a split batch", async () => {
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => ({
      votes: {},
      follows: Object.fromEntries(query.follows.map((name) => [name, true])),
      communities: {},
      ...(query.preferences ? { preferences: { hideAutomated: false, locale: null } } : {}),
    }));
    const { client, run } = setup(fetchState);
    const follows = Array.from({ length: MAX_VIEWER_ACCOUNTS + 1 }, (_, i) => `user${i}`);
    const thread = client.request({ preferences: true });
    const card = client.request({ follows });
    run();
    const [state] = await Promise.all([thread, card]);
    expect(fetchState).toHaveBeenCalledTimes(2);
    expect(fetchState.mock.calls.map(([query]) => query.preferences)).toEqual([true, undefined]);
    expect(state.preferences).toEqual({ hideAutomated: false, locale: null });
    const { client: plain, run: runPlain } = setup(fetchState);
    const unasked = plain.request({ follows: ["bob"] });
    runPlain();
    expect("preferences" in (await unasked)).toBe(false);
  });

  it("asks for the unread count in exactly one request of a split batch, kept when another chunk fails", async () => {
    let call = 0;
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => {
      call += 1;
      if (call === 2) throw new Error("offline");
      return { votes: {}, follows: Object.fromEntries(query.follows.map((name) => [name, true])), communities: {}, ...(query.notifications ? { notifications: 4 } : {}) };
    });
    const { client, run } = setup(fetchState);
    const follows = Array.from({ length: MAX_VIEWER_ACCOUNTS * 2 + 1 }, (_, i) => `user${i}`);
    const badge = client.request({ notifications: true });
    const card = client.request({ follows });
    run();
    const [state] = await Promise.all([badge, card]);
    expect(fetchState).toHaveBeenCalledTimes(3);
    expect(fetchState.mock.calls.filter(([query]) => query.notifications).length).toBe(1);
    expect(state.notifications).toBe(4);
    expect(Object.keys(state.follows ?? {})).toHaveLength(follows.length - MAX_VIEWER_ACCOUNTS);
  });

  it("splits follows and communities by the server's cap too, never dropping any (regression)", async () => {
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => ({
      votes: {},
      follows: Object.fromEntries(query.follows.map((name) => [name, true])),
      communities: Object.fromEntries(query.communities.map((name) => [name, true])),
    }));
    const { client, run } = setup(fetchState);
    const follows = Array.from({ length: MAX_VIEWER_ACCOUNTS + 3 }, (_, i) => `user${i}`);
    const communities = Array.from({ length: MAX_VIEWER_ACCOUNTS * 2 + 1 }, (_, i) => `hive-${i}`);
    const pending = client.request({ follows, communities });
    run();
    const state = await pending;
    expect(fetchState).toHaveBeenCalledTimes(3);
    for (const [query] of fetchState.mock.calls) {
      expect(query.follows.length).toBeLessThanOrEqual(MAX_VIEWER_ACCOUNTS);
      expect(query.communities.length).toBeLessThanOrEqual(MAX_VIEWER_ACCOUNTS);
    }
    expect(Object.keys(state.follows ?? {})).toHaveLength(follows.length);
    expect(Object.keys(state.communities ?? {})).toHaveLength(communities.length);
  });

  it("keeps what answered when one of the split requests fails", async () => {
    let call = 0;
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => {
      call += 1;
      if (call === 2) throw new Error("offline");
      return { votes: Object.fromEntries(query.votes.map(({ author, permlink }) => [`${author}/${permlink}`, null])), follows: {}, communities: {} };
    });
    const { client, run } = setup(fetchState);
    const votes = Array.from({ length: MAX_VIEWER_VOTE_TARGETS + 1 }, (_, i) => ({ author: "bob", permlink: `p${i}` }));
    const pending = client.request({ votes });
    run();
    const state = await pending;
    expect(Object.keys(state.votes ?? {})).toHaveLength(MAX_VIEWER_VOTE_TARGETS);
  });

  it("splits saved-state targets by the same cap, merges them, keeps what answered when a chunk fails, unread count on one request", async () => {
    let call = 0;
    const fetchState = vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => {
      call += 1;
      if (call === 3) throw new Error("offline");
      return {
        votes: {},
        follows: {},
        communities: {},
        saves: Object.fromEntries(query.saves.map(({ author, permlink }) => [`${author}/${permlink}`, true])),
        ...(query.notifications ? { notifications: 2 } : {}),
      };
    });
    const { client, run } = setup(fetchState);
    const saves = Array.from({ length: MAX_VIEWER_VOTE_TARGETS * 2 + 5 }, (_, i) => ({ author: "bob", permlink: `s${i}` }));
    const badge = client.request({ notifications: true });
    const cards = client.request({ saves, votes: saves.slice(0, 3) });
    run();
    const [state] = await Promise.all([badge, cards]);
    expect(fetchState).toHaveBeenCalledTimes(3);
    for (const [query] of fetchState.mock.calls) expect(query.saves.length).toBeLessThanOrEqual(MAX_VIEWER_VOTE_TARGETS);
    expect(fetchState.mock.calls.filter(([query]) => query.notifications).length).toBe(1);
    expect(state.notifications).toBe(2);
    // The third chunk (5 targets) failed: those stay unknown, the rest are known.
    expect(Object.keys(state.saves ?? {})).toHaveLength(MAX_VIEWER_VOTE_TARGETS * 2);
    expect(state.saves?.["bob/s0"]).toBe(true);
    expect(state.saves?.[`bob/s${MAX_VIEWER_VOTE_TARGETS * 2}`]).toBeUndefined();
  });

  it("answers 'unknown' (null parts) when the request fails", async () => {
    const { client, run } = setup(async () => {
      throw new Error("offline");
    });
    const pending = client.request({ follows: ["bob"] });
    run();
    expect(await pending).toEqual({ votes: null, follows: null, communities: null, saves: null });
  });
});

import { describe, expect, it, vi } from "vitest";

import { MAX_VIEWER_VOTE_TARGETS } from "@/domain/viewer/viewer";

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

  it("answers 'unknown' (null parts) when the request fails", async () => {
    const { client, run } = setup(async () => {
      throw new Error("offline");
    });
    const pending = client.request({ follows: ["bob"] });
    run();
    expect(await pending).toEqual({ votes: null, follows: null, communities: null, saves: null });
  });
});

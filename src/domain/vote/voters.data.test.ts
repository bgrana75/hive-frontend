import { beforeEach, describe, expect, it, vi } from "vitest";

/** The voters DAL: the post-id query shape, the page size and keyset paging, and the count. HafSQL is replaced. */

const query = vi.hoisted(() => vi.fn());
const call = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: vi.fn() }));
vi.mock("@/server/hafsql", async () => (await import("@/test/hafsql-mock")).hafsqlMock(query));
vi.mock("@/server/hive-rpc", async (original) => ({ ...(await original<typeof import("@/server/hive-rpc")>()), hiveRpc: { call } }));

const { getVoteCounts, getVoterOf, getVotersPage, getVotersSummary, voterRowsPage } = await import("./vote.data");
const { HafsqlUnavailableError } = await import("@/server/hafsql/errors");
const { VOTERS_PAGE_SIZE } = await import("./vote");

const row = (i: number) => ({ voter: `voter${String(i).padStart(3, "0")}`, percent: i % 5 === 0 ? -5000 : 10000, rshares: String((100 - i) * 1e10 * (i % 5 === 0 ? -1 : 1)), last_update: new Date(Date.UTC(2026, 11, 23, 10, 0, i)) });

beforeEach(() => {
  query.mockReset();
  call.mockReset();
});

/** condenser_api.get_active_votes for `rows` (plus a removed vote, weight 0), as a node sends it. */
function chainVotes(rows: ReturnType<typeof row>[]) {
  call.mockImplementation(async (_method: string, _params: unknown, schema: { parse: (value: unknown) => unknown }) =>
    schema.parse([
      ...rows.map(({ voter, percent, rshares, last_update }) => ({ voter, percent, rshares: Number(rshares), weight: 1, reputation: 0, time: last_update.toISOString().slice(0, 19) })),
      { voter: "removed", percent: 0, rshares: 0, weight: 0, reputation: 0, time: "2026-12-23T09:00:00" },
    ]),
  );
}

describe("getVotersPage", () => {
  it("reads by the post's id (the index), biggest first, one row more than a page to know if there is more", async () => {
    query.mockResolvedValueOnce(Array.from({ length: VOTERS_PAGE_SIZE + 1 }, (_, i) => row(i + 1)));
    const page = await getVotersPage("bob", "post", "value", null);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("hv.post_id = (SELECT hp.id FROM hivemind_app.hive_posts hp");
    expect(sql).toContain("hv.vote_percent <> 0");
    expect(sql).toContain("ORDER BY abs(hv.rshares) DESC, va.name DESC");
    expect(sql).toContain(`LIMIT ${VOTERS_PAGE_SIZE + 1}`);
    expect(params).toEqual(["bob", "post"]);
    expect(page.voters).toHaveLength(VOTERS_PAGE_SIZE);
    expect(page.voters[4]).toEqual({ voter: expect.objectContaining({ name: "voter005" }), weight: -5000, rshares: -95e10, votedAt: "2026-12-23T10:00:05.000Z" });
    expect(page.next).toBe(`${80 * 1e10}~voter020`);
  });

  it("the next page continues after the cursor; the last page has no cursor", async () => {
    query.mockResolvedValueOnce([row(21), row(22)]);
    const page = await getVotersPage("bob", "post", "value", "800000000000~voter020");
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("(abs(hv.rshares), va.name) < ($3::bigint, $4)");
    expect(params).toEqual(["bob", "post", "800000000000", "voter020"]);
    expect(page.next).toBeNull();
  });

  it("newest first pages by time", async () => {
    query.mockResolvedValueOnce([row(1)]);
    await getVotersPage("bob", "post", "newest", "2026-12-23T10:00:05.000Z~voter005");
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("ORDER BY hv.last_update DESC, va.name DESC");
    expect(sql).toContain("(hv.last_update, va.name) < ($3::timestamp, $4)");
    expect(params).toEqual(["bob", "post", "2026-12-23T10:00:05.000Z", "voter005"]);
  });

  it("a forged cursor reads nothing", async () => {
    expect(await getVotersPage("bob", "post", "value", "1;DROP~x")).toEqual({ voters: [], next: null });
    expect(query).not.toHaveBeenCalled();
  });
});

describe("getVotersSummary and getVoterOf", () => {
  it("the count and net rshares of current votes", async () => {
    query.mockResolvedValueOnce([{ total: 689, net: "648163893417402" }]);
    expect(await getVotersSummary("hiveio", "p")).toEqual({ total: 689, netRshares: 648163893417402 });
  });

  it("the viewer's own vote, or null", async () => {
    query.mockResolvedValueOnce([row(3)]).mockResolvedValueOnce([]);
    expect((await getVoterOf("bob", "post", "voter003"))?.weight).toBe(10000);
    expect(query.mock.calls[0][1]).toEqual(["bob", "post", "voter003"]);
    expect(await getVoterOf("bob", "post", "nobody")).toBeNull();
  });
});

describe("the voters list with HafSQL down (condenser_api.get_active_votes)", () => {
  const all = Array.from({ length: 45 }, (_, i) => row(i + 1));

  it("pages in memory exactly as the SQL keyset does, for both sorts", () => {
    const value = voterRowsPage(all, "value", null, 21);
    expect(value.map(({ voter }) => voter).slice(0, 5)).toEqual(["voter001", "voter002", "voter003", "voter004", "voter005"]);
    const next = voterRowsPage(all, "value", { key: String(80 * 1e10), voter: "voter020" }, 3);
    expect(next.map(({ voter }) => voter)).toEqual(["voter021", "voter022", "voter023"]);
    const newest = voterRowsPage(all, "newest", { key: "2026-12-23T10:00:05.000Z", voter: "voter005" }, 2);
    expect(newest.map(({ voter }) => voter)).toEqual(["voter004", "voter003"]);
  });

  it("the same first page, count and own vote as HafSQL gives", async () => {
    query.mockResolvedValueOnce(all.slice(0, VOTERS_PAGE_SIZE + 1));
    const primary = await getVotersPage("bob", "post", "value", null);
    query.mockRejectedValue(new HafsqlUnavailableError());
    chainVotes(all);
    expect(await getVotersPage("bob", "post", "value", null)).toEqual(primary);
    expect(await getVotersSummary("bob", "post")).toEqual({
      total: 45,
      netRshares: all.reduce((sum, { rshares }) => sum + Number(rshares), 0),
    });
    expect((await getVoterOf("bob", "post", "voter003"))?.weight).toBe(10000);
    expect(await getVoterOf("bob", "post", "removed")).toBeNull();
  });

  it("both down: the error, as before", async () => {
    const outage = new HafsqlUnavailableError();
    query.mockRejectedValue(outage);
    call.mockRejectedValue(new Error("no node answered"));
    await expect(getVotersSummary("bob", "post")).rejects.toBe(outage);
  });
});

describe("getVoteCounts", () => {
  it("one query for all items by their unique keys, each counted over the post_id index with the list's rule", async () => {
    query.mockResolvedValueOnce([
      { author: "alice", permlink: "a", votes: 12 },
      { author: "bob", permlink: "b", votes: 0 },
    ]);
    const counts = await getVoteCounts([
      { author: "alice", permlink: "a" },
      { author: "bob", permlink: "b" },
      { author: "carol", permlink: "not-indexed-yet" },
    ]);
    const [sql, params] = query.mock.calls[0];
    expect(query).toHaveBeenCalledTimes(1);
    expect(sql).toContain("FROM unnest($1::text[], $2::text[]) AS k(author, permlink)");
    expect(sql).toContain("WHERE hv.post_id = hp.id AND hv.vote_percent <> 0");
    expect(sql).toContain("hp.counter_deleted = 0");
    expect(params).toEqual([
      ["alice", "bob", "carol"],
      ["a", "b", "not-indexed-yet"],
    ]);
    expect(counts).toEqual({ "alice/a": 12, "bob/b": 0 });
  });
});

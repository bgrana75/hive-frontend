import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  allowSearch: vi.fn(async () => true),
  getSearchSuggestions: vi.fn(async () => ({ communities: [], people: [], topics: [{ tag: "hive", url: "/t/hive", posts: 1 }] })),
}));
vi.mock("@/domain/search/search.data", () => m);

import { GET } from "./route";

const get = (q: string) => GET(new Request(`http://localhost/api/search/suggest?q=${encodeURIComponent(q)}`));

beforeEach(() => {
  m.allowSearch.mockClear();
  m.getSearchSuggestions.mockClear();
});

describe("GET /api/search/suggest", () => {
  it("answers with the suggestions for a parsed query, counted against the suggestion limit", async () => {
    const response = await get("  hive  ");
    expect(response.status).toBe(200);
    expect(m.allowSearch).toHaveBeenCalledWith("searchSuggest");
    expect(m.getSearchSuggestions).toHaveBeenCalledWith("hive");
    expect((await response.json()).topics).toHaveLength(1);
  });

  it("a text below the minimum gets nothing and costs nothing", async () => {
    const response = await get("h");
    expect(await response.json()).toEqual({ communities: [], people: [], topics: [] });
    expect(m.allowSearch).not.toHaveBeenCalled();
  });

  it("429 over the limit, without reading", async () => {
    m.allowSearch.mockResolvedValueOnce(false);
    const response = await get("hive");
    expect(response.status).toBe(429);
    expect(m.getSearchSuggestions).not.toHaveBeenCalled();
  });

  it("503 when the limit cannot be checked, never a thrown error", async () => {
    m.allowSearch.mockRejectedValueOnce(new Error("db down"));
    const response = await get("hive");
    expect(response.status).toBe(503);
  });
});

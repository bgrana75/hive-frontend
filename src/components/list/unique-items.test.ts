import { describe, expect, it } from "vitest";

import { uniqueItems } from "./unique-items";

type Page = { asOf: string; items: { id: number; key: string }[] };

describe("uniqueItems", () => {
  it("keeps each item once across pages, from the page that first had it, by key (not row id)", () => {
    const pages: Page[] = [
      { asOf: "a", items: [{ id: 2, key: "x/new" }, { id: 1, key: "x/natal" }] },
      // The chain's page: the same post under HafSQL's id.
      { asOf: "b", items: [{ id: 152159844, key: "x/natal" }, { id: 152000000, key: "x/older" }] },
    ];
    const items = uniqueItems(pages, (page) => page.items, (item) => item.key);
    expect(items.map(({ item, page }) => [item.key, item.id, page.asOf])).toEqual([
      ["x/new", 2, "a"],
      ["x/natal", 1, "a"],
      ["x/older", 152000000, "b"],
    ]);
  });

  it("leaves out what is shown elsewhere (pinned above the list) and repeats within a page", () => {
    const pages: Page[] = [{ asOf: "a", items: [{ id: 1, key: "p" }, { id: 2, key: "q" }, { id: 3, key: "q" }] }];
    expect(uniqueItems(pages, (page) => page.items, (item) => item.key, new Set(["p"])).map(({ item }) => item.id)).toEqual([2]);
  });
});

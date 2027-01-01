import { describe, expect, it } from "vitest";

import { createLastGood } from "./last-good";

describe("createLastGood", () => {
  it("keeps the latest value per key and drops the least recently stored beyond max", () => {
    const last = createLastGood<number>({ max: 2 });
    last.set("a", 1);
    last.set("b", 2);
    last.set("a", 3);
    last.set("c", 4);
    expect([last.get("a"), last.get("b"), last.get("c")]).toEqual([3, undefined, 4]);
  });
});

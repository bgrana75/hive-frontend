import { describe, expect, it } from "vitest";

import { planTextClamp } from "./text-clamp";

describe("planTextClamp", () => {
  it("never cuts a short text, however tall its picture", () => {
    expect(planTextClamp([{ text: 20, media: true }], 200, 20)).toBeNull();
    expect(planTextClamp([{ text: 20, media: false }, { text: 0, media: true }], 200, 20)).toBeNull();
  });

  it("cuts long text at the budget, clipping the block that crosses it", () => {
    const plan = planTextClamp([{ text: 120, media: false }, { text: 120, media: false }, { text: 60, media: false }], 200, 20);
    expect(plan).toEqual([{ kind: "show" }, { kind: "clip", height: 80 }, { kind: "hide" }]);
  });

  it("keeps pictures whole: one after the cut stays visible, one beside the cut text shows its block whole", () => {
    expect(planTextClamp([{ text: 300, media: false }, { text: 0, media: true }], 200, 20)).toEqual([
      { kind: "clip", height: 200 },
      { kind: "show" },
    ]);
    expect(planTextClamp([{ text: 180, media: false }, { text: 100, media: true }, { text: 40, media: false }], 200, 20)).toEqual([
      { kind: "show" },
      { kind: "show" },
      { kind: "hide" },
    ]);
  });

  it("allows the slack before cutting", () => {
    expect(planTextClamp([{ text: 215, media: false }], 200, 20)).toBeNull();
    expect(planTextClamp([{ text: 221, media: false }], 200, 20)).toEqual([{ kind: "clip", height: 200 }]);
  });
});

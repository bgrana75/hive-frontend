import { describe, expect, it } from "vitest";

import { applyKnownToggle, confirmToggle, newToggle, rollBackToggle, shownToggle, startToggle } from "./optimistic-toggle";

describe("the optimistic on/off machine (Follow, Join)", () => {
  it("shows off while unknown, then the server's value", () => {
    expect(shownToggle(newToggle())).toBe(false);
    expect(shownToggle(applyKnownToggle(newToggle(), true))).toBe(true);
    expect(applyKnownToggle(newToggle(), undefined)).toEqual(newToggle());
  });

  it("flips at once, keeps the flip when confirmed", () => {
    const sending = startToggle(applyKnownToggle(newToggle(), false));
    expect(shownToggle(sending)).toBe(true);
    expect(sending.phase).toBe("sending");
    expect(startToggle(sending)).toBe(sending);
    expect(confirmToggle(sending)).toEqual({ known: true, wish: null, phase: "idle" });
  });

  it("rolls back to the known value on failure, and ignores late server values while sending", () => {
    const sending = startToggle(applyKnownToggle(newToggle(), true));
    expect(shownToggle(sending)).toBe(false);
    expect(applyKnownToggle(sending, true)).toBe(sending);
    const back = rollBackToggle(sending);
    expect(shownToggle(back)).toBe(true);
    expect(rollBackToggle(back)).toBe(back);
    expect(confirmToggle(back)).toBe(back);
  });
});

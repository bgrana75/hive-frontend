import { describe, expect, it } from "vitest";

import { initials } from "./initials";

describe("initials", () => {
  it("takes the first letter of up to two words", () => {
    expect(initials("erikah")).toBe("E");
    expect(initials("Photography Lovers")).toBe("PL");
    expect(initials("Foodies Bee Hive")).toBe("FB");
  });

  it("splits account names on dots, dashes and underscores and drops a leading @", () => {
    expect(initials("@steven-patrick")).toBe("SP");
    expect(initials("hive.gaming")).toBe("HG");
  });

  it("keeps whole characters outside the basic plane and returns empty for empty names", () => {
    expect(initials("😀 smile")).toBe("😀S");
    expect(initials("")).toBe("");
  });
});

import { describe, expect, it } from "vitest";

import { rollColumns } from "./rolling-count-columns";

const changed = (from: string, to: string) => rollColumns(from, to).map(({ char, changed: moved }) => (moved ? char.toUpperCase() + "*" : char)).join("");

describe("rollColumns", () => {
  it("only the digits that changed roll, compared from the right", () => {
    expect(changed("86", "87")).toBe("87*");
    expect(changed("129", "130")).toBe("13*0*");
  });

  it("a longer number rolls its new leading digits", () => {
    expect(changed("99", "100")).toBe("1*0*0*");
    expect(changed("100", "99")).toBe("9*9*");
  });

  it("compact texts keep their unchanged parts still", () => {
    expect(changed("1.2K", "1.3K")).toBe("1.3*K");
  });

  it("the same text changes nothing", () => {
    expect(rollColumns("42", "42").every(({ changed: moved }) => !moved)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";

import { foldText } from "./fold-text";

describe("foldText", () => {
  it("lower-cases and drops accents in Portuguese, Spanish and French", () => {
    expect(foldText("Eleição São Paulo")).toBe("eleicao sao paulo");
    expect(foldText("Fotografía ÑANDÚ")).toBe("fotografia nandu");
    expect(foldText("Crème Brûlée")).toBe("creme brulee");
  });

  it("leaves other scripts and plain text alone", () => {
    expect(foldText("hive 2026")).toBe("hive 2026");
    expect(foldText("한국어")).toBe("한국어");
  });
});

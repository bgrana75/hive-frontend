import { describe, expect, it } from "vitest";

import { languageName } from "./language-name";

describe("languageName", () => {
  it("names a known language in the locale", () => {
    expect(languageName("en", "en")).toBe("English");
    expect(languageName("es", "en")).toBe("Spanish");
  });

  it("falls back to the code for unknown or malformed codes", () => {
    expect(languageName("zz", "en")).toBe("ZZ");
    expect(languageName("not a code", "en")).toBe("NOT A CODE");
  });
});

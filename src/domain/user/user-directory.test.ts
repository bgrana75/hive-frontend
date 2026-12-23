import { describe, expect, it } from "vitest";

import { accountPrefixOf, cleanDisplayName, DISPLAY_NAME_MAX_LENGTH, personMatcher } from "./user-directory";

describe("cleanDisplayName", () => {
  it("trims, collapses spaces and drops invisible characters", () => {
    expect(cleanDisplayName("  Érika   H. ​", "erikah")).toBe("Érika H.");
    expect(cleanDisplayName("evil‮eman", "x")).toBe("evileman");
  });

  it("is null when missing, not a string, empty or the account name again", () => {
    expect(cleanDisplayName(null, "erikah")).toBeNull();
    expect(cleanDisplayName("   ", "erikah")).toBeNull();
    expect(cleanDisplayName("Erikah", "erikah")).toBeNull();
  });

  it("is bounded", () => {
    expect(cleanDisplayName("x".repeat(100), "erikah")).toHaveLength(DISPLAY_NAME_MAX_LENGTH);
  });
});

describe("accountPrefixOf", () => {
  it("lower-cases and drops a leading @; refuses what no account name can start with", () => {
    expect(accountPrefixOf("@Erik")).toBe("erik");
    expect(accountPrefixOf("peak.snaps")).toBe("peak.snaps");
    expect(accountPrefixOf("two words")).toBeNull();
    expect(accountPrefixOf("-dash")).toBeNull();
    expect(accountPrefixOf("a".repeat(17))).toBeNull();
  });
});

describe("personMatcher", () => {
  const erika = { name: "erikah", displayName: "Érika Hernández" };
  it("matches the start of the name, or any part of the display name with accents ignored", () => {
    expect(personMatcher("@erik")(erika)).toBe("name");
    expect(personMatcher("hernandez")(erika)).toBe("display");
    expect(personMatcher("ERIKA HER")(erika)).toBe("display");
    expect(personMatcher("rikah")(erika)).toBeNull();
    expect(personMatcher("z")({ name: "bob", displayName: "Zed" })).toBeNull();
  });
});

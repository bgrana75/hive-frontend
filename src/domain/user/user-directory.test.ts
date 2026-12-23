import { describe, expect, it } from "vitest";

import { accountPrefixOf, personMatcher } from "./user-directory";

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
    // An account without a display name of its own (the name again) matches by its name only.
    expect(personMatcher("ikah")({ name: "erikah", displayName: "erikah" })).toBeNull();
  });
});

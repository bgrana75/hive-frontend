import { describe, expect, it } from "vitest";

import { contentPreferencesOf, DEFAULT_CONTENT_PREFERENCES } from "./content-preference";

describe("content preferences", () => {
  it("default to hiding automated comments and snaps (today's behaviour)", () => {
    expect(DEFAULT_CONTENT_PREFERENCES).toEqual({ hideAutomated: true });
  });

  it("read a stored row, anything missing or malformed being the default", () => {
    expect(contentPreferencesOf({ hideAutomated: false })).toEqual({ hideAutomated: false });
    expect(contentPreferencesOf({ hideAutomated: true })).toEqual({ hideAutomated: true });
    expect(contentPreferencesOf(null)).toEqual(DEFAULT_CONTENT_PREFERENCES);
    expect(contentPreferencesOf({ hideAutomated: "no" })).toEqual(DEFAULT_CONTENT_PREFERENCES);
  });
});

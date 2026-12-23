import { describe, expect, it } from "vitest";

import { contentPreferencesOf, contentPreferencesUpdateSchema, DEFAULT_CONTENT_PREFERENCES } from "./content-preference";

describe("content preferences", () => {
  it("default to hiding automated comments and snaps (today's behaviour) and no chosen language", () => {
    expect(DEFAULT_CONTENT_PREFERENCES).toEqual({ hideAutomated: true, locale: null });
  });

  it("read a stored row, anything missing or malformed being its default", () => {
    expect(contentPreferencesOf({ hideAutomated: false, locale: null })).toEqual({ hideAutomated: false, locale: null });
    expect(contentPreferencesOf({ hideAutomated: true, locale: "pt-BR" })).toEqual({ hideAutomated: true, locale: "pt-BR" });
    expect(contentPreferencesOf(null)).toEqual(DEFAULT_CONTENT_PREFERENCES);
    expect(contentPreferencesOf({ hideAutomated: "no", locale: "pt-BR" })).toEqual({ hideAutomated: true, locale: "pt-BR" });
    expect(contentPreferencesOf({ hideAutomated: false, locale: "klingon" })).toEqual({ hideAutomated: false, locale: null });
  });

  it("accept an update of any one choice, never an empty one or an unknown language", () => {
    expect(contentPreferencesUpdateSchema.safeParse({ locale: "pt-BR" }).success).toBe(true);
    expect(contentPreferencesUpdateSchema.safeParse({ hideAutomated: false }).success).toBe(true);
    expect(contentPreferencesUpdateSchema.safeParse({ locale: null }).success).toBe(true);
    expect(contentPreferencesUpdateSchema.safeParse({}).success).toBe(false);
    expect(contentPreferencesUpdateSchema.safeParse({ locale: "fr" }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { MEASUREMENT, measurementDays, toMeasurementDay, type MeasurementCounts } from "./feed-measurement";

const counts = (overrides: Partial<MeasurementCounts> = {}): MeasurementCounts => ({
  day: new Date("2027-01-02T00:00:00Z"),
  surface: "post",
  readers: 10,
  impressions: 200,
  opens: 50,
  completionSum: 30,
  completionCount: 40,
  likes: 6,
  comments: 2,
  follows: 1,
  newAuthor: 80,
  ...overrides,
});

describe("toMeasurementDay", () => {
  it("gives rates per impression, completion over opened posts with a length, and counts per 100 impressions", () => {
    expect(toMeasurementDay(counts())).toEqual({
      day: "2027-01-02",
      surface: "post",
      suppressed: false,
      readers: 10,
      impressions: 200,
      openRate: 0.25,
      averageCompletion: 0.75,
      likesPer100: 3,
      commentsPer100: 1,
      followsPer100: 0.5,
      newAuthorShare: 0.4,
    });
  });

  it("shows no numbers for a day with fewer than MEASUREMENT.minReaders readers (not an aggregate)", () => {
    expect(toMeasurementDay(counts({ readers: MEASUREMENT.minReaders - 1 }))).toEqual({ day: "2027-01-02", surface: "post", suppressed: true });
  });

  it("leaves comments and completion unknown when they cannot be derived", () => {
    const day = toMeasurementDay(counts({ comments: null, completionCount: 0, completionSum: 0 }));
    expect(day).toEqual(expect.objectContaining({ commentsPer100: null, averageCompletion: null }));
  });
});

describe("measurementDays", () => {
  it("defaults, and stays within one day and the reading retention", () => {
    expect(measurementDays(null)).toBe(MEASUREMENT.defaultDays);
    expect(measurementDays(0)).toBe(1);
    expect(measurementDays(1_000)).toBe(MEASUREMENT.maxDays);
    expect(measurementDays(7.9)).toBe(7);
  });
});

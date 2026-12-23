import { describe, expect, it } from "vitest";

import { matchTopics } from "./topic-directory";

const tags = [
  { tag: "photography", posts: 120 },
  { tag: "hive", posts: 100 },
  { tag: "naturephotography", posts: 40 },
  { tag: "fotografía", posts: 30 },
  { tag: "photo", posts: 10 },
];

describe("matchTopics", () => {
  it("lists tags starting with the text first, then tags containing it, most used first", () => {
    expect(matchTopics(tags, "photo", 10).map(({ tag }) => tag)).toEqual(["photography", "photo", "naturephotography"]);
  });

  it("ignores a leading #, case and accents; spaces count as hyphens", () => {
    expect(matchTopics(tags, "#FOTOGRAFIA", 10)).toEqual([{ tag: "fotografía", url: "/t/fotograf%C3%ADa", posts: 30 }]);
    expect(matchTopics([{ tag: "travel-photo", posts: 3 }], "travel photo", 10).map(({ tag }) => tag)).toEqual(["travel-photo"]);
  });

  it("is bounded and empty for an empty text", () => {
    expect(matchTopics(tags, "o", 2)).toHaveLength(2);
    expect(matchTopics(tags, " # ", 5)).toEqual([]);
  });
});

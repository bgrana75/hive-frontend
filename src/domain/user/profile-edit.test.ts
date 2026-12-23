import { describe, expect, it } from "vitest";

import { MAX_POSTING_JSON_METADATA_BYTES } from "@/lib/hive-operations";

import {
  EMPTY_PROFILE_FIELDS,
  isProfileImageUrl,
  mergeProfileMetadata,
  parsePostingMetadata,
  profileFieldProblems,
  profileFieldsOf,
  profileMetadataDigest,
  profileUpdateInputSchema,
  profileUpdateOperation,
  type ProfileFields,
} from "./profile-edit";

const fields = (overrides: Partial<ProfileFields> = {}): ProfileFields => ({ ...EMPTY_PROFILE_FIELDS, ...overrides });

describe("mergeProfileMetadata", () => {
  it("keeps every key it does not edit, inside profile and beside it, and sets version 2", () => {
    const base = JSON.stringify({
      profile: { name: "Old", about: "Old about", pinned: "post-1", dtube_pub: "key", version: 1 },
      tokens: [{ symbol: "LEO" }],
      beneficiaries: [],
    });
    const merged = mergeProfileMetadata(base, fields({ name: "Alice", about: "New about", website: "alice.example" }), false);
    expect(JSON.parse(merged ?? "")).toEqual({
      profile: { name: "Alice", about: "New about", pinned: "post-1", dtube_pub: "key", version: 2, website: "alice.example" },
      tokens: [{ symbol: "LEO" }],
      beneficiaries: [],
    });
  });

  it("removes an emptied field and trims what it writes", () => {
    const base = JSON.stringify({ profile: { name: "Old", location: "Lisbon", cover_image: "https://x.example/c.jpg" } });
    expect(JSON.parse(mergeProfileMetadata(base, fields({ name: "  Alice  ", about: "line one\r\nline two\n" }), false) ?? "")).toEqual({
      profile: { name: "Alice", about: "line one\nline two", version: 2 },
    });
  });

  it("starts from {} when the metadata is empty, and replaces a profile that is not an object", () => {
    expect(mergeProfileMetadata("", fields({ name: "A" }), false)).toBe('{"profile":{"name":"A","version":2}}');
    expect(mergeProfileMetadata('{"profile":"text","x":1}', fields({ name: "A" }), false)).toBe('{"profile":{"name":"A","version":2},"x":1}');
  });

  it("never replaces metadata that is not a JSON object unless the user confirmed a reset", () => {
    for (const base of ["{broken", "[1,2]", "null", '"text"', "42"]) {
      expect(mergeProfileMetadata(base, fields({ name: "A" }), false)).toBeNull();
      expect(mergeProfileMetadata(base, fields({ name: "A" }), true)).toBe('{"profile":{"name":"A","version":2}}');
    }
  });

  it("refuses a result over the size cap", () => {
    const base = JSON.stringify({ other: "x".repeat(MAX_POSTING_JSON_METADATA_BYTES - 40) });
    expect(mergeProfileMetadata(base, fields(), false)).not.toBeNull();
    expect(mergeProfileMetadata(base, fields({ about: "y".repeat(100) }), false)).toBeNull();
  });
});

describe("profileFieldProblems", () => {
  it("accepts empty and ordinary fields", () => {
    expect(profileFieldProblems(fields())).toEqual({});
    expect(
      profileFieldProblems(
        fields({ name: "Alice 🐝", about: "Two\nlines", location: "Lisboa", website: "https://alice.example/me", profileImage: "https://images.hive.blog/a.jpg", coverImage: "http://old.example/c.png" }),
      ),
    ).toEqual({});
  });

  it("flags lengths in characters, not bytes", () => {
    expect(profileFieldProblems(fields({ name: "é".repeat(40) }))).toEqual({});
    expect(profileFieldProblems(fields({ name: "x".repeat(41), location: "x".repeat(61), about: "x".repeat(301), website: `https://a.example/${"x".repeat(200)}` }))).toEqual({
      name: "too-long",
      location: "too-long",
      about: "too-long",
      website: "too-long",
    });
  });

  it("flags line breaks in one-line fields, control characters, bad links and images", () => {
    expect(
      profileFieldProblems(
        fields({ name: "A\nB", location: "x\u0007", about: "bell\u0007", website: "javascript:alert(1)", profileImage: "data:image/png;base64,AAAA", coverImage: "https://user:pw@x.example/a.jpg" }),
      ),
    ).toEqual({ name: "invalid", location: "invalid", about: "invalid", website: "invalid", profileImage: "invalid", coverImage: "invalid" });
  });
});

describe("isProfileImageUrl", () => {
  it("accepts http(s) links with a real host only", () => {
    expect(isProfileImageUrl("https://images.hive.blog/DQm/a.png")).toBe(true);
    for (const url of ["images.hive.blog/a.png", "ftp://x.example/a.png", "https://localhost/a.png", "https://x.example/a b.png", `https://x.example/${"a".repeat(1000)}`]) {
      expect(isProfileImageUrl(url)).toBe(false);
    }
  });
});

describe("profileFieldsOf", () => {
  it("takes posting metadata first, then the older json_metadata, field by field", () => {
    expect(profileFieldsOf('{"profile":{"name":"New"}}', '{"profile":{"name":"Old","about":"Legacy","profile_image":"https://x.example/a.png"}}')).toEqual(
      fields({ name: "New", about: "Legacy", profileImage: "https://x.example/a.png" }),
    );
    expect(profileFieldsOf("{broken", null)).toEqual(fields());
  });
});

describe("parsePostingMetadata", () => {
  it("is {} for empty text and null for anything that is not a JSON object", () => {
    expect(parsePostingMetadata("  ")).toEqual({});
    expect(parsePostingMetadata('{"a":1}')).toEqual({ a: 1 });
    expect(parsePostingMetadata("[]")).toBeNull();
    expect(parsePostingMetadata("{")).toBeNull();
  });
});

describe("profileUpdateOperation", () => {
  it("writes only posting_json_metadata, with an empty json_metadata and no keys", () => {
    const input = profileUpdateInputSchema.parse({ fields: fields({ name: "Alice" }), base: '{"x":1}', reset: false });
    expect(profileUpdateOperation("alice", input)).toEqual([
      "account_update2",
      { account: "alice", json_metadata: "", posting_json_metadata: '{"x":1,"profile":{"name":"Alice","version":2}}', extensions: [] },
    ]);
  });

  it("is refused by the input schema for bad fields, unconfirmed resets and oversized bases", () => {
    for (const input of [
      { fields: fields({ website: "mailto:a@b.c" }), base: "", reset: false },
      { fields: fields(), base: "{", reset: false },
      { fields: fields(), base: "x".repeat(MAX_POSTING_JSON_METADATA_BYTES + 1), reset: true },
      { fields: { name: "A" }, base: "", reset: false },
    ]) {
      expect(profileUpdateInputSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("profileMetadataDigest", () => {
  it("is the SHA-256 hex of the text", async () => {
    expect(await profileMetadataDigest("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

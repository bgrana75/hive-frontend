import { describe, expect, it } from "vitest";

import { HAFSQL_OID, hafsqlTypes, parseTimestampArrayUtc, parseTimestampUtc } from "./type-parsers";

const parser = (oid: number) => hafsqlTypes.getTypeParser(oid, "text") as (value: string) => unknown;

describe("HafSQL type parsers", () => {
  it("reads a zone-less timestamp as UTC, whatever the machine's zone", () => {
    expect(parseTimestampUtc("2026-12-19 18:46:03").toISOString()).toBe("2026-12-19T18:46:03.000Z");
    expect(parseTimestampUtc("2026-12-19 18:46:03.123456").toISOString()).toBe(
      "2026-12-19T18:46:03.123Z",
    );
    expect(parser(HAFSQL_OID.TIMESTAMP)("1970-01-01 00:00:00")).toEqual(new Date(0));
  });

  it("maps infinity to the extreme Date values", () => {
    expect(parseTimestampUtc("infinity").getTime()).toBe(8.64e15);
    expect(parseTimestampUtc("-infinity").getTime()).toBe(-8.64e15);
  });

  it("reads timestamp[] as UTC, keeping NULLs", () => {
    expect(parseTimestampArrayUtc('{"2026-12-19 18:46:03",NULL,"1970-01-01 00:00:00"}')).toEqual([
      new Date("2026-12-19T18:46:03Z"),
      null,
      new Date(0),
    ]);
    expect(parseTimestampArrayUtc("{}")).toEqual([]);
    expect(parser(HAFSQL_OID.TIMESTAMP_ARRAY)('{"2026-12-19 18:46:03"}')).toEqual([
      new Date("2026-12-19T18:46:03Z"),
    ]);
  });

  it("keeps timestamptz on the driver default (already zone-correct)", () => {
    expect(parser(1184)("2026-12-19 18:46:03+00")).toEqual(new Date("2026-12-19T18:46:03Z"));
  });

  it("keeps bigint ids as exact strings", () => {
    const opId = "483907067522842632";
    // The trap: as a JS number this id is already a different id.
    expect(String(Number(opId))).not.toBe(opId);
    expect(parser(HAFSQL_OID.INT8)(opId)).toBe(opId);
    expect(parser(HAFSQL_OID.INT8_ARRAY)(`{1,${opId}}`)).toEqual(["1", opId]);
  });

  it("keeps numeric as exact decimal text", () => {
    expect(parser(HAFSQL_OID.NUMERIC)("353670023313.251247")).toBe("353670023313.251247");
  });

  it("keeps date as YYYY-MM-DD text", () => {
    expect(parser(HAFSQL_OID.DATE)("2026-12-19")).toBe("2026-12-19");
  });

  it("leaves other types on the driver default", () => {
    expect(parser(23)("42")).toBe(42);
    expect(parser(16)("t")).toBe(true);
    expect(parser(3802)('{"a":1}')).toEqual({ a: 1 });
  });
});

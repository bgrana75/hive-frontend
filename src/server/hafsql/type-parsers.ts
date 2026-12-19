import "server-only";

import { types, type CustomTypesConfig } from "pg";

/**
 * How HafSQL column types arrive in JavaScript. Applied to the HafSQL pool only (never through the
 * process-wide `pg.types.setTypeParser`), so Prisma's own `pg` connections are unaffected.
 *
 * | Postgres type                  | JS value  | Why                                                                     |
 * |--------------------------------|-----------|-------------------------------------------------------------------------|
 * | `timestamp` (no zone), `[]`    | `Date`    | Hivemind stores UTC in zone-less columns; the driver default reads local time. |
 * | `timestamptz`                  | `Date`    | Driver default, already correct.                                       |
 * | `date`                         | `string`  | `YYYY-MM-DD`. The driver default makes a local-midnight `Date`, which shifts the day. |
 * | `bigint` (`int8`), `[]`        | `string`  | Operation ids exceed `Number.MAX_SAFE_INTEGER`. Use `BigInt(value)` for maths. |
 * | `numeric`                      | `string`  | Exact decimal text. Amounts and rshares can exceed double precision, so the mapper decides. |
 * | `int2`, `int4`, `float*`, `bool`, `json`, `jsonb` | driver default | Already lossless.                    |
 */

const OID = {
  INT8: 20,
  DATE: 1082,
  TIMESTAMP: 1114,
  TIMESTAMP_ARRAY: 1115,
  NUMERIC: 1700,
  INT8_ARRAY: 1016,
} as const;

/** The largest and smallest instants a JS `Date` can hold, for Postgres `infinity` / `-infinity`. */
const MAX_DATE_MS = 8.64e15;

/** Parses a zone-less Postgres `timestamp` text value as UTC. */
export function parseTimestampUtc(value: string): Date {
  if (value === "infinity") return new Date(MAX_DATE_MS);
  if (value === "-infinity") return new Date(-MAX_DATE_MS);
  // BC dates (`… BC`) are not used by Hive data and come out as an Invalid Date.
  return new Date(`${value.replace(" ", "T")}Z`);
}

/**
 * Parses a one-dimensional `timestamp[]` text value (`{"2026-12-19 18:46:03",NULL}`). Timestamp
 * elements never contain commas, quotes or backslashes, so a split is exact here.
 */
export function parseTimestampArrayUtc(value: string): (Date | null)[] {
  const inner = value.slice(1, -1);
  if (inner === "") return [];
  return inner
    .split(",")
    .map((element) => (element === "NULL" ? null : parseTimestampUtc(element.replace(/^"|"$/g, ""))));
}

const asText = (value: string) => value;

const OVERRIDES: Partial<Record<number, (value: string) => unknown>> = {
  [OID.TIMESTAMP]: parseTimestampUtc,
  [OID.TIMESTAMP_ARRAY]: parseTimestampArrayUtc,
  [OID.DATE]: asText,
  [OID.INT8]: asText,
  [OID.NUMERIC]: asText,
};

/** The `types` option for the HafSQL pool. */
export const hafsqlTypes: CustomTypesConfig = {
  getTypeParser: ((oid: number, format?: "text" | "binary") => {
    const override = format === "binary" ? undefined : OVERRIDES[oid];
    // Everything else, including int8[] and numeric[] (already strings), keeps the driver default.
    return override ?? types.getTypeParser(oid, format);
  }) as CustomTypesConfig["getTypeParser"],
};

export { OID as HAFSQL_OID };

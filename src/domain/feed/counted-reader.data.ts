import "server-only";

import { minRawReputation } from "@/domain/user/user";
import { Prisma } from "@/generated/prisma/client";

import { COUNTED_READER } from "./feed";

/**
 * The SQL twin of `isCountedReader` (feed.ts): true when the account in `account` was a counted reader
 * at the time in `at` (both SQL fragments over the caller's own rows). Two primary-key lookups, on
 * `account_age` (creation time and reputation; no row = age unknown = not counted; a reputation not
 * read yet passes) and `automated_account`, so it adds no query of its own. Used by Hot's likes
 * (HOT_INPUT_COLUMNS) and the anonymous read counts (read-stats.data.ts).
 */
export function countedReaderSql(account: Prisma.Sql, at: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(EXISTS (SELECT 1 FROM account_age ra WHERE ra.account = ${account}
      AND ra.created_at <= ${at} - make_interval(days => ${COUNTED_READER.minAccountAgeDays}::int)
      AND (ra.reputation IS NULL OR ra.reputation >= ${minRawReputation(COUNTED_READER.minReputation)}::bigint))
    AND NOT EXISTS (SELECT 1 FROM automated_account ra_auto WHERE ra_auto.account = ${account}))`;
}

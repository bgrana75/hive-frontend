import "server-only";

import { markProfileDirty } from "@/domain/interest-profile/interest-profile.data";
import { hitRateLimit } from "@/domain/rate-limit/rate-limit.data";
import { getSession } from "@/domain/session/session.data";
import { getDb } from "@/server/db";
import { isSameOrigin } from "@/server/request";

import { changesProfile, compactReport, type ReadingReport, type ReadingReportResult, storedSourceOf, storedValueOf } from "./reading";
import { getPersonalise } from "./reading.data";

/**
 * Stores a report from the logged-in reader's browser: same origin only, session required
 * (anonymous events are not stored), rate-limited per account, dropped without storing when
 * personalisation is off. Impressions and opens are kept once per post per report, dwell summed,
 * a gallery at its furthest picture (`compactReport`); an impression's list (`source`) is checked
 * against FEED_SOURCES (`other` when unknown) and stored for the measurement report only.
 */
export async function recordReadingReport(report: ReadingReport): Promise<ReadingReportResult> {
  if (!(await isSameOrigin())) return { status: "forbidden" };
  const session = await getSession();
  if (!session) return { status: "not-logged-in" };
  const { account } = session;
  if (!(await hitRateLimit("readingReport", `account:${account}`)).allowed) return { status: "rate-limited" };
  if (!(await getPersonalise(account))) return { status: "off" };
  const events = compactReport(report.events);
  await getDb().readingEvent.createMany({
    data: events.map((event) => ({
      account,
      kind: event.kind,
      author: event.author,
      permlink: event.permlink,
      value: storedValueOf(event),
      source: storedSourceOf(event),
    })),
  });
  if (changesProfile(events)) await markProfileDirty(account);
  return { status: "stored", count: events.length };
}

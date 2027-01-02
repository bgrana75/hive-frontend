/**
 * `pnpm feed:report [limit]`: prints the top of the public Hot feed as it would be shown now, with
 * the score breakdown per post (quality inputs, penalties, freshness) and the caps' effect, so a
 * change to the feed rules (src/domain/feed/feed.ts) can be judged on real data.
 *
 * `pnpm feed:report --for-you <fixture.json> [limit]`: the same for the For-you feed of the
 * interest profile in a fixture file (`{ account, profile: { authors, communities, tags, terms?,
 * fatigue?, signals }, muted?, following? }`, e.g. src/jobs/for-you-fixture.example.json): per row
 * its source, slot, author reputation and account age, reactions, Hot rank and rank under the
 * previous formula, matched terms and every score factor (author fade included), a "hidden" marker;
 * then the share by source and slot, how many rows are new to the top, the hidden summary (payout is
 * a diagnostic there only), what each guard removed, the reader's most lifted and most faded authors
 * and top terms, and the time the ranking took. `--for-you --account <name>` reads
 * that account's stored profile, reading history and likes instead: personal data, only with the
 * account owner's consent. The seen rules (fresh on reload) are reported too: rows under "You're
 * caught up" are flagged `caught-up`, and a summary line says how many candidates were held back,
 * how many of them the top would have shown without the hold, how many came back demoted after it,
 * where the divider falls, and what opened, liked and shown-too-often removed (with the exclusions).
 * `--reload` simulates a reload: the list's first page (POST_PAGE_SIZE posts) counts as shown just
 * now, and the report shows the list the reload would get.
 *
 * `pnpm feed:report --shorts [limit]`: the logged-out Shorts feed (src/domain/feed/shorts.ts): the
 * shorts 3Speak lists for the window (2–3 GETs of its public read API) joined to our mirror, each
 * with its score parts, and the time each read took.
 *
 * `pnpm feed:report --measure [days]`: the measurement report (src/domain/feed/feed-measurement.ts):
 * per UTC day and source (the list that first showed the post that day; "unknown" before sources were recorded), impressions, open rate, completion of opened posts, likes,
 * comments and follows per 100 impressions, and the share of impressions of authors the reader had
 * never responded to. Aggregates only, rows under MEASUREMENT.minReaders readers without numbers.
 *
 * Reads our database only (the public mirror, plus the stored profile in `--account` mode; `--shorts`
 * also reads 3Speak's list); needs DATABASE_URL. Not part of the app.
 */
import { readFileSync } from "node:fs";

import { z } from "zod";

import {
  explainForYouFeed,
  HIDDEN,
  storedReportInput,
  type ForYouReportInput,
  type ForYouReportItem,
  type ForYouReportSummary,
} from "@/domain/feed/for-you-report.data";
import { MEASUREMENT, type MeasurementDay } from "@/domain/feed/feed-measurement";
import { readFeedMeasurement } from "@/domain/feed/feed-measurement.data";
import { FOR_YOU } from "@/domain/feed/for-you";
import { closeIngestConnections } from "@/domain/ingest/ingest.data";
import { parseAffinityMap } from "@/domain/interest-profile/interest-profile";
import { parseStoredNetwork } from "@/domain/interest-profile/network";
import { POST_PAGE_SIZE } from "@/domain/post/post";
import { explainHotFeed, type HotReportItem } from "@/domain/post/post.data";
import { explainShortsFeed, type ShortsReportItem } from "@/domain/video/short.data";
import { createLogger } from "@/server/logger";

const DEFAULT_LIMIT = 40;
const TITLE_WIDTH = 44;

const log = createLogger("feed-report", { out: (line) => process.stdout.write(`${line}\n`) });

const cut = (text: string, width: number) => {
  const chars = Array.from(text);
  return (chars.length > width ? `${chars.slice(0, width - 1).join("")}…` : text).padEnd(width);
};

function describeItem({ rank, title, author, community, replyCount, inputs, breakdown, capDeferred, capForced }: HotReportItem) {
  const flags = [
    ...Object.entries(breakdown.flags).flatMap(([flag, on]) => (on ? [flag] : [])),
    ...(capDeferred ? ["cap-deferred"] : []),
    ...(capForced ? ["cap-forced"] : []),
  ];
  return [
    String(rank).padStart(3),
    cut(title, TITLE_WIDTH),
    cut(author, 16),
    cut(community ?? "-", 20),
    `rep ${String(replyCount).padStart(4)}`,
    `hum ${String(inputs.humanRepliers).padStart(3)}`,
    `eng ${String(inputs.engagedRepliers ?? "-").padStart(3)}`,
    `1ln ${inputs.oneLinerReplies ?? "-"}/${inputs.humanReplies ?? "-"}`,
    `ser ${inputs.seriesCount ?? "-"} tpl ${inputs.templateCount ?? "-"}`,
    `q ${breakdown.quality.toFixed(2)} ×p ${breakdown.penalty.toFixed(2)} ×f ${breakdown.freshness.toFixed(2)} = ${breakdown.score.toFixed(3)}`,
    flags.join(","),
  ].join(" | ");
}

function describeForYouItem(
  { rank, candidate, title, breakdown, slot, capDeferred, capForced, caughtUp, hotRank, oldRank, payoutMilliHbd, hidden }: ForYouReportItem,
  asOf: Date,
  networkOverlap: Record<string, number> | undefined,
) {
  const overlap = networkOverlap?.[candidate.author];
  const flags = [
    ...(caughtUp ? ["caught-up"] : []),
    ...(slot ? [slot] : []),
    ...(hidden ? ["hidden"] : []),
    ...(capDeferred ? ["cap-deferred"] : []),
    ...(capForced ? ["cap-forced"] : []),
  ];
  const ageDays = candidate.authorCreatedAt ? Math.floor((asOf.getTime() - candidate.authorCreatedAt.getTime()) / 86_400_000) : null;
  return [
    String(rank).padStart(3),
    cut(breakdown.source, 9),
    cut(title, TITLE_WIDTH),
    cut(candidate.author, 16),
    `rep ${candidate.authorReputation ?? "?"} age ${ageDays ?? "?"}d`,
    cut(candidate.community ?? "-", 12),
    `likes ${candidate.likes} hum ${candidate.humanRepliers} pay ${(payoutMilliHbd / 1000).toFixed(2)} hot#${hotRank} old#${oldRank}`,
    `words ${candidate.wordCount ?? "?"} read ${candidate.opens ?? 0}/${candidate.readers ?? 0}`,
    `topic ${breakdown.topicMatch.toFixed(2)} term ${breakdown.termMatch.toFixed(2)}${breakdown.matchedTerms.length ? ` [${breakdown.matchedTerms.slice(0, 4).join(",")}]` : ""} author ${breakdown.authorMatch.toFixed(2)}${breakdown.followed ? " followed" : ""}${breakdown.networkMatch > 0 ? ` net ${breakdown.networkMatch.toFixed(2)}${overlap !== undefined ? ` (${overlap} in common)` : ""}` : ""}`,
    `int ${breakdown.interest.toFixed(2)} × pop ${breakdown.popularity.toFixed(2)} × p ${breakdown.hot.penalty.toFixed(2)} × f ${breakdown.hot.freshness.toFixed(2)} × rq ${breakdown.readQuality.toFixed(2)} × disc ${breakdown.discovery.toFixed(2)} × fade ${breakdown.authorFade.toFixed(2)} × seen ${breakdown.seenFactor.toFixed(2)} = ${breakdown.score.toFixed(3)}`,
    flags.join(","),
  ].join(" | ");
}

const counts = (map: Record<string, number>) =>
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => `${key} ${value}`)
    .join(", ") || "-";

function describeSummary(summary: ForYouReportSummary, shown: number) {
  const lines = [
    `sources: ${counts(summary.bySource)}`,
    `slots: ${counts(summary.bySlot)}`,
    `new to the top ${shown} (not in the previous formula's top ${shown}): ${summary.newToTop}`,
    `hidden before: ${summary.hidden} (below Hot's quality bar ${summary.belowHotQuality}, ≤${HIDDEN.maxReactions} likes+repliers ${summary.fewReactions}, payout < ${HIDDEN.maxPayoutMilliHbd / 1000} HBD ${summary.lowPayout}; payout is a diagnostic only)`,
    `excluded candidates: ${counts(summary.excluded)}`,
    `seen rules: ${summary.seenRules.heldBack} held back (shown in the last ${FOR_YOU.seen.holdBackHours} h), ${summary.seenRules.heldFromTop} of them in the top ${shown} without the hold; ` +
      `${summary.seenRules.returningDemoted} back after their hold, demoted; divider ${summary.seenRules.dividerAt === null ? "not in the top" : `above #${summary.seenRules.dividerAt}`}; ` +
      `left out: opened ${summary.excluded.opened ?? 0}, liked ${summary.excluded.liked ?? 0}, shown too often ${summary.excluded["shown-too-often"] ?? 0}, not interested ${summary.excluded["not-interested"] ?? 0}` +
      (summary.seenRules.reloadAfter === null ? "" : `; simulated reload after ${summary.seenRules.reloadAfter} shown`),
    `discoverable: ${summary.discoverable}; on-profile quiet posts not discoverable: ${counts(summary.discoveryBlocked)}`,
    `most lifted authors: ${summary.liftedAuthors.map(({ author, affinity }) => `${author} ${affinity.toFixed(1)}`).join(", ") || "-"}`,
    `most faded authors: ${summary.fadedAuthors.map(({ author, excess, factor }) => `${author} ${excess.toFixed(1)} → ×${factor.toFixed(2)}`).join(", ") || "-"}`,
    `network: ${summary.networkInTop} of the top ${shown} by network authors; ${summary.networkCandidates} candidates by them, ${summary.networkDiscoverable} discoverable; strongest: ${
      summary.networkAuthors.map(({ author, strength, overlap }) => `${author} ${strength.toFixed(2)}${overlap !== null ? `/${overlap}` : ""}`).join(", ") || "-"
    }`,
    `top terms: ${summary.topTerms.map(({ term, affinity }) => `${term} ${affinity.toFixed(1)}`).join(", ") || "-"}`,
  ];
  for (const line of lines) process.stdout.write(`${line}\n`);
}

function describeShortItem({ rank, author, permlink, asset, breakdown, exploration, capDeferred }: ShortsReportItem) {
  const flags = [
    ...Object.entries(breakdown.hot.flags).flatMap(([flag, on]) => (on ? [flag] : [])),
    ...(exploration ? ["explore"] : []),
    ...(capDeferred ? ["cap-deferred"] : []),
  ];
  return [
    String(rank).padStart(3),
    cut(author, 16),
    cut(permlink, 32),
    cut(asset, 24),
    `q ${breakdown.hot.quality.toFixed(2)} ×p ${breakdown.hot.penalty.toFixed(2)} ×f ${breakdown.hot.freshness.toFixed(2)} = ${breakdown.hot.score.toFixed(3)}`,
    `× int ${breakdown.interest.toFixed(2)} × seen ${breakdown.seenFactor.toFixed(2)} = ${breakdown.score.toFixed(3)}`,
    flags.join(","),
  ].join(" | ");
}

async function shortsReport(args: string[]) {
  const limit = Number.parseInt(args[0] ?? "", 10) || DEFAULT_LIMIT;
  const { asOf, keys, candidates, items, timings } = await explainShortsFeed(limit);
  log.info(
    `Shorts as of ${asOf.toISOString()}: ${keys} listed by 3Speak (${timings.threespeakMs} ms), ${candidates} in our mirror (${timings.mirrorMs} ms), top ${items.length}`,
  );
  for (const item of items) process.stdout.write(`${describeShortItem(item)}\n`);
}

const fixtureSchema = z.object({
  account: z.string().min(1),
  profile: z.object({
    authors: z.unknown(),
    communities: z.unknown(),
    tags: z.unknown(),
    terms: z.unknown().optional(),
    fatigue: z.unknown().optional(),
    /** The stored network's shape: { authors: { name: 0–1 }, overlap: { name: n }, used }. */
    network: z.unknown().optional(),
    signals: z.number().int().nonnegative(),
  }),
  muted: z.array(z.string()).optional(),
  following: z.array(z.string()).optional(),
});

function fixtureInput(path: string): ForYouReportInput {
  const fixture = fixtureSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  const network = parseStoredNetwork(fixture.profile.network);
  return {
    account: fixture.account,
    profile: {
      authors: parseAffinityMap(fixture.profile.authors),
      communities: parseAffinityMap(fixture.profile.communities),
      tags: parseAffinityMap(fixture.profile.tags),
      terms: parseAffinityMap(fixture.profile.terms),
      fatigue: parseAffinityMap(fixture.profile.fatigue),
      network: network.authors,
      signals: fixture.profile.signals,
    },
    networkOverlap: network.overlap,
    muted: fixture.muted,
    following: fixture.following,
  };
}

async function forYouReport(args: string[]) {
  const accountAt = args.indexOf("--account");
  const fixture = args.find((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--account" && Number.isNaN(Number(arg)));
  const limit = Number.parseInt(args.find((arg) => /^\d+$/.test(arg)) ?? "", 10) || DEFAULT_LIMIT;
  const base =
    accountAt >= 0 ? await storedReportInput(args[accountAt + 1] ?? "", { live: args.includes("--live-network") }) : fixture ? fixtureInput(fixture) : null;
  if (!base) throw new Error("usage: feed:report --for-you <fixture.json> [limit] | --for-you --account <name> [--live-network] [limit] [--reload]");
  const input = args.includes("--reload") ? { ...base, reloadAfter: POST_PAGE_SIZE } : base;
  const { asOf, candidates, loadMs, rankMs, items, summary } = await explainForYouFeed(input, limit);
  log.info(
    `For you (${input.account}, ${input.profile.signals} signals) as of ${asOf.toISOString()}: ${candidates} candidates, ` +
      `loaded in ${Math.round(loadMs)} ms, ranked and paged in ${rankMs.toFixed(1)} ms, top ${items.length}`,
  );
  for (const item of items) process.stdout.write(`${describeForYouItem(item, asOf, input.networkOverlap)}\n`);
  describeSummary(summary, items.length);
}

const percent = (value: number) => `${(value * 100).toFixed(1)} %`;

function describeMeasurementDay(row: MeasurementDay) {
  if (row.suppressed) return `${row.day} ${row.source}: fewer than ${MEASUREMENT.minReaders} readers, not shown`;
  const per = `per ${MEASUREMENT.perImpressions} impressions`;
  return (
    `${row.day} ${row.source}: ${row.readers} readers, ${row.impressions} impressions, opened ${percent(row.openRate)}, ` +
    `completion of opened ${row.averageCompletion === null ? "-" : percent(row.averageCompletion)}, ` +
    `${per}: likes ${row.likesPer100.toFixed(1)}, comments ${row.commentsPer100 === null ? "-" : row.commentsPer100.toFixed(1)}, follows ${row.followsPer100.toFixed(1)}; ` +
    `new authors ${percent(row.newAuthorShare)}`
  );
}

async function measurementReport(args: string[]) {
  const asked = Number.parseInt(args[0] ?? "", 10);
  const rows = await readFeedMeasurement(Number.isNaN(asked) ? null : asked);
  log.info(`Feed measurement: ${rows.length} day and source rows (UTC days; aggregates only; a post counts for the list that first showed it that day)`);
  for (const row of rows) process.stdout.write(`${describeMeasurementDay(row)}\n`);
}

async function hotReport(args: string[]) {
  const limit = Number.parseInt(args[0] ?? "", 10) || DEFAULT_LIMIT;
  const { asOf, candidates, items } = await explainHotFeed(limit);
  log.info(`Hot as of ${asOf.toISOString()}: ${candidates} candidates, top ${items.length}`);
  for (const item of items) process.stdout.write(`${describeItem(item)}\n`);
}

const args = process.argv.slice(2);
const report = args.includes("--for-you")
  ? forYouReport(args.filter((arg) => arg !== "--for-you"))
  : args.includes("--shorts")
    ? shortsReport(args.filter((arg) => arg !== "--shorts"))
    : args.includes("--measure")
      ? measurementReport(args.filter((arg) => arg !== "--measure"))
      : hotReport(args);
report
  .catch((error: unknown) => {
    log.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => closeIngestConnections());

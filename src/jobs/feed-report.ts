/**
 * `pnpm feed:report [limit]`: prints the top of the public Hot feed as it would be shown now, with
 * the score breakdown per post (quality inputs, penalties, freshness) and the caps' effect, so a
 * change to the feed rules (src/domain/feed/feed.ts) can be judged on real data.
 *
 * `pnpm feed:report --for-you <fixture.json> [limit]`: the same for the For-you feed of the
 * interest profile in a fixture file (`{ account, profile: { authors, communities, tags, signals },
 * muted? }`, e.g. src/jobs/for-you-fixture.example.json), with the interest terms, the reading
 * demotion, exploration slots and the time the ranking took. `--for-you --account <name>` reads
 * that account's stored profile and reading history instead: personal data, only with the
 * account owner's consent.
 *
 * `pnpm feed:report --shorts [limit]`: the logged-out Shorts feed (src/domain/feed/shorts.ts): the
 * shorts 3Speak lists for the window (2–3 GETs of its public read API) joined to our mirror, each
 * with its score parts, and the time each read took.
 *
 * Reads our database only (the public mirror, plus the stored profile in `--account` mode; `--shorts`
 * also reads 3Speak's list); needs DATABASE_URL. Not part of the app.
 */
import { readFileSync } from "node:fs";

import { z } from "zod";

import { explainForYouFeed, storedReportInput, type ForYouReportInput, type ForYouReportItem } from "@/domain/feed/for-you-report.data";
import { closeIngestConnections } from "@/domain/ingest/ingest.data";
import { parseAffinityMap } from "@/domain/interest-profile/interest-profile";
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

function describeForYouItem({ rank, candidate, breakdown, exploration, capDeferred, capForced }: ForYouReportItem) {
  const flags = [...(exploration ? ["explore"] : []), ...(capDeferred ? ["cap-deferred"] : []), ...(capForced ? ["cap-forced"] : [])];
  return [
    String(rank).padStart(3),
    cut(String(candidate.id), 7),
    cut(candidate.author, 16),
    cut(candidate.community ?? "-", 12),
    cut(candidate.tags.slice(0, 3).join(",") || "-", 24),
    `hot ${breakdown.hot.score.toFixed(3)}`,
    `topic ${breakdown.topicMatch.toFixed(2)} author ${breakdown.authorMatch.toFixed(2)} conf ${breakdown.confidence.toFixed(2)}`,
    `× int ${breakdown.interest.toFixed(2)} × seen ${breakdown.seenFactor.toFixed(2)} = ${breakdown.score.toFixed(3)}`,
    flags.join(","),
  ].join(" | ");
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
  profile: z.object({ authors: z.unknown(), communities: z.unknown(), tags: z.unknown(), signals: z.number().int().nonnegative() }),
  muted: z.array(z.string()).optional(),
});

function fixtureInput(path: string): ForYouReportInput {
  const fixture = fixtureSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  return {
    account: fixture.account,
    profile: {
      authors: parseAffinityMap(fixture.profile.authors),
      communities: parseAffinityMap(fixture.profile.communities),
      tags: parseAffinityMap(fixture.profile.tags),
      signals: fixture.profile.signals,
    },
    muted: fixture.muted,
  };
}

async function forYouReport(args: string[]) {
  const accountAt = args.indexOf("--account");
  const fixture = args.find((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--account" && Number.isNaN(Number(arg)));
  const limit = Number.parseInt(args.find((arg) => /^\d+$/.test(arg)) ?? "", 10) || DEFAULT_LIMIT;
  const input = accountAt >= 0 ? await storedReportInput(args[accountAt + 1] ?? "") : fixture ? fixtureInput(fixture) : null;
  if (!input) throw new Error("usage: feed:report --for-you <fixture.json> [limit] | --for-you --account <name> [limit]");
  const { asOf, candidates, loadMs, rankMs, items } = await explainForYouFeed(input, limit);
  log.info(
    `For you (${input.account}, ${input.profile.signals} signals) as of ${asOf.toISOString()}: ${candidates} candidates, ` +
      `loaded in ${Math.round(loadMs)} ms, ranked and paged in ${rankMs.toFixed(1)} ms, top ${items.length}`,
  );
  for (const item of items) process.stdout.write(`${describeForYouItem(item)}\n`);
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
    : hotReport(args);
report
  .catch((error: unknown) => {
    log.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => closeIngestConnections());

/**
 * `pnpm ingest`: one ingest pass, then exit (docs/INGEST.md). Mirrors communities, new posts and
 * snaps, replies and likes from HafSQL into our database, refreshes recent content, derives the
 * feed's quality facts, rebuilds the For-you interest profiles that changed, and prunes what is
 * kept only for a while (old content, signing audit rows, expired pending actions, old reading
 * events). Every stream resumes from its cursor, so an interrupted pass loses
 * nothing.
 *
 * Two modes over ONE stream list: the full pass (`pnpm ingest`, every 5 minutes) runs every
 * stream; the light pass (`pnpm ingest:light`, `--light`, every 30 seconds) runs only the streams
 * marked `light`: what a new post or like needs to reach the feed, flagged. Passes may overlap:
 * cursors are compare-and-set per page and every write is idempotent (docs/INGEST.md §3).
 *
 * Runs in plain Node outside Next.js; `package.json` starts it with tsx (TypeScript and the `@/`
 * alias), `--conditions=react-server` (so `server-only` imports resolve to its no-op build) and
 * `--env-file-if-exists=.env`. Exit code 1 when any stream failed.
 */
import { detectAutomatedAccounts, ingestReplies } from "@/domain/comment/comment.data";
import { syncCommunities } from "@/domain/community/community.data";
import {
  backfillDerived,
  backfillLanguages,
  backfillSnapCommunities,
  computeSeries,
  ingestContent,
  moderateNewContent,
  refreshContent,
} from "@/domain/content/content.data";
import { describeResult, type IngestStream, type StreamResult } from "@/domain/ingest/ingest";
import { closeIngestConnections, IngestConflictError } from "@/domain/ingest/ingest.data";
import { pruneRetention } from "@/domain/ingest/retention.data";
import { rebuildInterestProfiles } from "@/domain/interest-profile/interest-profile.data";
import { ingestLikes } from "@/domain/like/like.data";
import { createLogger } from "@/server/logger";

interface Stream {
  name: IngestStream;
  run: () => Promise<StreamResult>;
  /** Also run by the light pass. */
  light: boolean;
}

/** Every stream, in pass order. */
const STREAMS: readonly Stream[] = [
  { name: "communities", run: syncCommunities, light: false },
  { name: "content", run: ingestContent, light: true },
  // A new post is checked against moderation and series before its first feed appearance.
  { name: "moderation", run: moderateNewContent, light: true },
  { name: "replies", run: ingestReplies, light: false },
  { name: "automated", run: detectAutomatedAccounts, light: false },
  { name: "likes", run: ingestLikes, light: true },
  { name: "refresh", run: refreshContent, light: false },
  { name: "derived", run: backfillDerived, light: false },
  { name: "snap-communities", run: backfillSnapCommunities, light: false },
  { name: "languages", run: backfillLanguages, light: false },
  { name: "series", run: computeSeries, light: true },
  // After likes: a like, save or reading report reaches the viewer's For-you profile within one light pass.
  { name: "profiles", run: () => rebuildInterestProfiles(), light: true },
  { name: "retention", run: () => pruneRetention(), light: false },
];

const light = process.argv.includes("--light");
const log = createLogger(light ? "ingest:light" : "ingest");

const describeError = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

async function main(): Promise<number> {
  const started = performance.now();
  let failures = 0;
  for (const { name, run } of STREAMS.filter((stream) => !light || stream.light)) {
    const streamStarted = performance.now();
    try {
      const result = await run();
      log.info(`${name}: ${describeResult(result, Math.round(performance.now() - streamStarted))}`);
    } catch (error) {
      if (error instanceof IngestConflictError) {
        // An overlapping pass committed this stream's next page first; it carries on from there.
        log.info(`${name}: yielded to a concurrent pass (${describeError(error)})`);
        continue;
      }
      failures += 1;
      log.error(`${name}: failed after ${Math.round(performance.now() - streamStarted)}ms: ${describeError(error)}`);
    }
  }
  await closeIngestConnections();
  const total = Math.round(performance.now() - started);
  log.info(`pass done in ${total}ms${failures > 0 ? `, ${failures} stream(s) failed` : ""}`);
  return failures > 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    log.error(describeError(error));
    process.exitCode = 1;
  },
);

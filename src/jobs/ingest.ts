/**
 * `pnpm ingest`: one ingest pass, then exit (docs/INGEST.md). Mirrors communities, new posts and
 * snaps, and likes from HafSQL into our database, refreshes recent content, and prunes old
 * content. A timer (systemd, later) runs it every few minutes; every stream resumes from its
 * cursor, so an interrupted pass loses nothing.
 *
 * Runs in plain Node outside Next.js; `package.json` starts it with tsx (TypeScript and the `@/`
 * alias), `--conditions=react-server` (so `server-only` imports resolve to its no-op build) and
 * `--env-file-if-exists=.env`. Exit code 1 when any stream failed.
 */
import { syncCommunities } from "@/domain/community/community.data";
import { backfillExcerpts, ingestContent, pruneContent, refreshContent } from "@/domain/content/content.data";
import { describeResult, type IngestStream, type StreamResult } from "@/domain/ingest/ingest";
import { closeIngestConnections } from "@/domain/ingest/ingest.data";
import { ingestLikes } from "@/domain/like/like.data";
import { createLogger } from "@/server/logger";

const STREAMS: readonly [IngestStream, () => Promise<StreamResult>][] = [
  ["communities", syncCommunities],
  ["content", ingestContent],
  ["likes", ingestLikes],
  ["refresh", refreshContent],
  ["excerpts", backfillExcerpts],
  ["retention", pruneContent],
];

const log = createLogger("ingest");

const describeError = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

async function main(): Promise<number> {
  const started = performance.now();
  let failures = 0;
  for (const [stream, run] of STREAMS) {
    const streamStarted = performance.now();
    try {
      const result = await run();
      log.info(`${stream}: ${describeResult(result, Math.round(performance.now() - streamStarted))}`);
    } catch (error) {
      failures += 1;
      log.error(`${stream}: failed after ${Math.round(performance.now() - streamStarted)}ms: ${describeError(error)}`);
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

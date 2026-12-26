/**
 * `pnpm ingest`: one ingest pass, then exit (docs/INGEST.md). Mirrors communities, new posts and
 * snaps, replies, likes and reblogs from HafSQL into our database, refreshes recent content, derives the
 * feed's quality facts, rebuilds the For-you interest profiles that changed, and prunes what is
 * kept only for a while (old content, signing audit rows, expired pending actions, old reading
 * events), creates requested Hive accounts one at a time (docs/AUTH.md §10, off by default), and
 * binds published 3Speak uploads to their Hive posts (docs/AUTH.md §9 "Video uploads").
 * Every stream resumes from its cursor, so an interrupted pass loses nothing.
 *
 * Two modes over ONE stream list: the full pass (`pnpm ingest`, every 5 minutes) runs every
 * stream; the light pass (`pnpm ingest:light`, `--light`, every 30 seconds) runs only the streams
 * marked `light`: what a new post or like needs to reach the feed, flagged. Passes may overlap:
 * cursors are compare-and-set per page and every write is idempotent (docs/INGEST.md §3).
 *
 * One source per pass (docs/INGEST.md §9): HafSQL normally; the chain (Hive API nodes) when HafSQL
 * is down or far behind, decided once at the start. On the chain, each stream runs its `onChain`
 * alternative, or is skipped (its HafSQL cursor waits and catches up once HafSQL is back), or runs
 * as usual when it needs no HafSQL. A stream that hits a HafSQL outage mid-pass runs its chain
 * alternative at once.
 *
 * Runs in plain Node outside Next.js; `package.json` starts it with tsx (TypeScript and the `@/`
 * alias), `--conditions=react-server` (so `server-only` imports resolve to its no-op build) and
 * `--env-file-if-exists=.env`. Exit code 1 when any stream failed.
 */
import { processCreationQueue } from "@/domain/account-creation/account-creation.data";
import { detectAutomatedAccounts, ingestReplies } from "@/domain/comment/comment.data";
import { syncCommunities } from "@/domain/community/community.data";
import {
  backfillDerived,
  backfillLanguages,
  backfillVideoEmbeds,
  backfillSnapCommunities,
  computeSeries,
  ingestContent,
  moderateNewContent,
  refreshContent,
  refreshContentFromChain,
} from "@/domain/content/content.data";
import { ingestChainBlocks } from "@/domain/ingest/chain-ingest.data";
import { describeResult, emptyQueryStats, type IngestStream, type StreamResult } from "@/domain/ingest/ingest";
import { closeIngestConnections, IngestConflictError } from "@/domain/ingest/ingest.data";
import {
  decidePassSource,
  endChainFallback,
  hafsqlOutageReason,
  readStaleMirrorAlarm,
  type PassSource,
} from "@/domain/ingest/ingest-source.data";
import { pruneRetention } from "@/domain/ingest/retention.data";
import { rebuildReadStats } from "@/domain/feed/read-stats.data";
import { rebuildInterestProfiles } from "@/domain/interest-profile/interest-profile.data";
import { refreshNetworks } from "@/domain/interest-profile/network.data";
import { computeTerms } from "@/domain/interest-profile/terms.data";
import { expirePendingLikesOnly, ingestLikes } from "@/domain/like/like.data";
import { ingestReblogs } from "@/domain/reblog/reblog.data";
import { linkPublishedVideos } from "@/domain/media/video-upload.data";
import { ingestAccountAges, ingestAccountAgesFromChain } from "@/domain/user/account-age.data";
import { ingestAuthorReputations, ingestAuthorReputationsFromChain } from "@/domain/user/author-reputation.data";
import { createLogger } from "@/server/logger";

type Run = () => Promise<StreamResult>;

interface Stream {
  name: IngestStream;
  run: Run;
  /** Also run by the light pass. */
  light: boolean;
  /**
   * On a chain pass: the chain alternative (given the chain head), "same" when the stream reads no
   * HafSQL, or why it is skipped (its HafSQL cursor waits).
   */
  onChain: ((source: ChainPass) => Promise<StreamResult>) | "same" | { skip: string };
}

type ChainPass = PassSource & { head: NonNullable<PassSource["head"]> };

/** Every stream, in pass order. */
const STREAMS: readonly Stream[] = [
  { name: "communities", run: syncCommunities, light: false, onChain: { skip: "HafSQL only; the directory changes slowly" } },
  // On the chain: posts, snaps, edits, deletes and likes from the blocks, in one cursor.
  { name: "content", run: ingestContent, light: true, onChain: ({ head }) => ingestChainBlocks(head) },
  // A new post is checked against moderation and series before its first feed appearance.
  { name: "moderation", run: moderateNewContent, light: true, onChain: { skip: "set from the bridge with each chain row" } },
  // A newcomer's first post gets its author's account age in the same light pass (the New users feed).
  { name: "account-ages", run: ingestAccountAges, light: true, onChain: () => ingestAccountAgesFromChain() },
  { name: "replies", run: ingestReplies, light: false, onChain: { skip: "HafSQL only; catches up from its cursor" } },
  { name: "automated", run: detectAutomatedAccounts, light: false, onChain: "same" },
  { name: "likes", run: ingestLikes, light: true, onChain: () => expirePendingLikesOnly() },
  // A reblog reaches followers' Following feeds within one light pass. On the chain the block source writes them.
  { name: "reblogs", run: ingestReblogs, light: true, onChain: { skip: "read from the blocks with content; catches up from its cursor" } },
  { name: "refresh", run: refreshContent, light: false, onChain: () => refreshContentFromChain() },
  { name: "derived", run: backfillDerived, light: false, onChain: "same" },
  // Chain rows get snap_community from the mapper; only the HafSQL backlog needs this.
  { name: "snap-communities", run: backfillSnapCommunities, light: false, onChain: { skip: "HafSQL only; chain rows have it from the mapper" } },
  { name: "languages", run: backfillLanguages, light: false, onChain: "same" },
  { name: "video-embeds", run: backfillVideoEmbeds, light: false, onChain: "same" },
  { name: "series", run: computeSeries, light: true, onChain: "same" },
  // After likes: a like, save or reading report reaches the viewer's For-you profile within one light pass.
  { name: "reputations", run: () => ingestAuthorReputations(), light: false, onChain: () => ingestAuthorReputationsFromChain() },
  { name: "terms", run: () => computeTerms(), light: false, onChain: "same" },
  { name: "read-stats", run: () => rebuildReadStats(), light: false, onChain: "same" },
  // Up to NETWORK.readersPerPass readers' networks a pass, each at most daily (about 1–2 s of HafSQL per reader).
  { name: "network", run: () => refreshNetworks(), light: false, onChain: { skip: "HafSQL only; a reader's network waits a pass" } },
  { name: "profiles", run: () => rebuildInterestProfiles(), light: true, onChain: "same" },
  { name: "retention", run: () => pruneRetention(), light: false, onChain: "same" },
  // One requested Hive account at a time, when the app account has a token (docs/AUTH.md §10). Off by default.
  { name: "account-creation", run: processCreationQueue, light: true, onChain: "same" },
  // Published 3Speak uploads bound to their Hive posts at 3Speak, retried until it lands (docs/AUTH.md §9). Reads no HafSQL.
  { name: "video-bridge", run: () => linkPublishedVideos(), light: true, onChain: "same" },
];

const skipped = (stream: IngestStream, reason: string): StreamResult => ({
  stream,
  read: 0,
  written: 0,
  skipped: reason,
  hafsql: emptyQueryStats(),
});

const onChainPass = (source: PassSource): source is ChainPass => source.source === "chain" && source.head !== null;

/** What a stream runs on this pass. */
function runnerOf(stream: Stream, source: PassSource): Run {
  if (!onChainPass(source) || stream.onChain === "same") return stream.run;
  const { onChain } = stream;
  return typeof onChain === "function" ? () => onChain(source) : async () => skipped(stream.name, onChain.skip);
}

/** The chain alternative to run when `stream` met a HafSQL outage on a HafSQL pass, or null. */
function chainRescue(stream: Stream, source: PassSource, error: unknown): Run | null {
  if (source.source !== "hafsql" || source.head === null || typeof stream.onChain !== "function") return null;
  const reason = hafsqlOutageReason(error);
  if (reason === null) return null;
  const { onChain } = stream;
  const rescue: ChainPass = { ...source, head: source.head, source: "chain", reason };
  return () => onChain(rescue);
}

const light = process.argv.includes("--light");
const log = createLogger(light ? "ingest:light" : "ingest");

const describeError = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

const describeSource = ({ source, reason, lagBlocks, head }: PassSource) =>
  `source=${source} (${reason}${lagBlocks !== null ? `, HafSQL ${lagBlocks} blocks behind` : ""}${head ? `, chain lib ${head.lib}` : ""})`;

async function runStream(stream: Stream, run: Run): Promise<"ok" | "yielded" | "failed"> {
  const started = performance.now();
  try {
    const result = await run();
    log.info(`${stream.name}: ${describeResult(result, Math.round(performance.now() - started))}`);
    return "ok";
  } catch (error) {
    if (error instanceof IngestConflictError) {
      // An overlapping pass committed this stream's next page first; it carries on from there.
      log.info(`${stream.name}: yielded to a concurrent pass (${describeError(error)})`);
      return "yielded";
    }
    log.error(`${stream.name}: failed after ${Math.round(performance.now() - started)}ms: ${describeError(error)}`);
    throw error;
  }
}

async function main(): Promise<number> {
  const started = performance.now();
  const source = await decidePassSource();
  log.info(describeSource(source));
  let failures = 0;
  let contentOnHafsql = false;
  for (const stream of STREAMS.filter((candidate) => !light || candidate.light)) {
    try {
      const outcome = await runStream(stream, runnerOf(stream, source));
      if (stream.name === "content" && outcome === "ok" && source.source === "hafsql") contentOnHafsql = true;
    } catch (error) {
      const rescue = chainRescue(stream, source, error);
      if (rescue) {
        log.info(`${stream.name}: HafSQL ${hafsqlOutageReason(error)} mid-pass; reading the chain instead`);
        const recovered = await runStream(stream, rescue).catch(() => "failed" as const);
        if (recovered !== "failed") continue;
      }
      failures += 1;
    }
  }
  // Back on HafSQL and its content stream caught up: the next switch starts from the mirror again.
  if (contentOnHafsql && source.wasOnChain) {
    await endChainFallback();
    log.info("chain fallback ended: HafSQL caught up from its own cursor");
  }
  // One loud line per pass while the mirror is stale: every stream may "succeed" with nothing new.
  const alarm = await readStaleMirrorAlarm().catch(() => null);
  if (alarm) log.error(alarm);
  await closeIngestConnections();
  const total = Math.round(performance.now() - started);
  log.info(`pass done in ${total}ms (${source.source})${failures > 0 ? `, ${failures} stream(s) failed` : ""}`);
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

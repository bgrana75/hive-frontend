/**
 * `pnpm feed:report [limit]`: prints the top of the public Hot feed as it would be shown now, with
 * the score breakdown per post (quality inputs, penalties, freshness) and the caps' effect, so a
 * change to the feed rules (src/domain/feed/feed.ts) can be judged on real data. Reads our mirror
 * only; needs DATABASE_URL. Not part of the app.
 */
import { closeIngestConnections } from "@/domain/ingest/ingest.data";
import { explainHotFeed, type HotReportItem } from "@/domain/post/post.data";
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

async function main() {
  const limit = Number.parseInt(process.argv[2] ?? "", 10) || DEFAULT_LIMIT;
  const { asOf, candidates, items } = await explainHotFeed(limit);
  log.info(`Hot as of ${asOf.toISOString()}: ${candidates} candidates, top ${items.length}`);
  for (const item of items) process.stdout.write(`${describeItem(item)}\n`);
}

main()
  .catch((error: unknown) => {
    log.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => closeIngestConnections());

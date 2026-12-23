import "server-only";

import { chainCommentCreatedAt, newestMirroredAt, readBridgePostsMetered, writeChainContent } from "@/domain/content/content.data";
import { contentKey } from "@/domain/content/content";
import { writeLikePage } from "@/domain/like/like.data";
import { parseLikeOperation } from "@/domain/like/like";
import { writeReblogPage } from "@/domain/reblog/reblog.data";
import { parseReblogOperation } from "@/domain/reblog/reblog";

import { blocksBefore, harvestBlocks, type BlockHarvest, type ChainBlock, type TouchedContent } from "./chain-blocks";
import { readBlocks } from "./chain-blocks.data";
import { emptyQueryStats, recordCalls, type QueryStats, type StreamResult } from "./ingest";
import { commitPage, finishRun, readStreamState, type Tx } from "./ingest.data";
import {
  BLOCKS_PER_CALL,
  CHAIN_RUN_BUDGET_MS,
  handoverCursor,
  HIVEMIND_HOLD_BLOCKS,
  MAX_POST_CALLS_PER_RUN,
  planBlocks,
  type ChainHead,
} from "./ingest-source";

/**
 * The ingest's block source (docs/INGEST.md §9): new, edited and deleted posts and snaps, and
 * likes and reblogs, read from Hive API nodes when HafSQL cannot serve them. The blocks say WHAT changed
 * (block_api.get_block_range); bridge.get_post says what it is now (the same rows the request-time
 * fallback reads), written by the content mirror's own write. Likes go through the likes index's
 * own page write, reblogs through the reblog index's (`writeReblogPage`). Each batch of blocks, its rows and the `chain` cursor (the last block read) are
 * committed in one transaction, so a run is resumable and two passes never write the same batch.
 *
 * Bounded per run: MAX_BLOCKS_PER_RUN blocks, MAX_POST_CALLS_PER_RUN post reads (the range is cut
 * at the block where they run out) and CHAIN_RUN_BUDGET_MS before a new batch starts.
 */

/** The posts written in a harvest, in order of first appearance. */
const writesOf = (harvest: BlockHarvest): TouchedContent[] => [...harvest.content.values()].filter(({ last }) => last === "write");

/**
 * Where the post-read budget runs out in `blocks`: the first block of the write that no longer fits,
 * or null when all fit. At least the first block is always read when nothing was read before, so a
 * very busy block cannot stall the source.
 */
function budgetCut(blocks: readonly ChainBlock[], writes: readonly TouchedContent[], remaining: number, firstBatch: boolean): number | null {
  if (writes.length <= remaining) return null;
  const cut = writes[Math.max(0, remaining)].firstBlock;
  return cut === blocks[0].num && firstBatch ? blocks[0].num + 1 : cut;
}

interface BatchResult {
  /** The blocks committed (a prefix of the batch); empty when the batch was held entirely. */
  blocks: ChainBlock[];
  posts: number;
  deletes: number;
  likes: number;
  reblogs: number;
  missing: number;
  held: boolean;
}

export async function ingestChainBlocks(head: ChainHead): Promise<StreamResult> {
  const started = performance.now();
  const rpc = emptyQueryStats();
  const state = await readStreamState("chain");

  let stored = state.cursor;
  if (stored === null) {
    // Switching to the chain: start just before HafSQL's last position (with overlap), and record
    // it at once, so the pass counts as "on the chain" from now on.
    const start = String(handoverCursor(await newestMirroredAt(), head));
    await commitPage("chain", null, start, async () => 0);
    stored = start;
  }
  const plan = planBlocks(Number(stored), head.lib);
  let cursor = plan.cursor;
  let blockCalls = 0;
  let written = 0;
  const totals = { blocks: 0, posts: 0, deletes: 0, likes: 0, reblogs: 0, missing: 0, held: 0, batches: 0 };

  // Hive API calls other than block reads: post reads, like targets.
  const postCalls = () => rpc.queries - blockCalls;
  while (cursor < plan.last && postCalls() < MAX_POST_CALLS_PER_RUN && performance.now() - started < CHAIN_RUN_BUDGET_MS) {
    const count = Math.min(BLOCKS_PER_CALL, plan.last - cursor);
    const readStarted = performance.now();
    const fetched = await readBlocks(cursor + 1, count);
    recordCalls(rpc, 1, performance.now() - readStarted);
    blockCalls += 1;
    if (fetched.length === 0) break;

    const batch = await prepareBatch(fetched, head, MAX_POST_CALLS_PER_RUN - postCalls(), totals.batches === 0, rpc);
    totals.batches += 1;
    totals.missing += batch.result.missing;
    if (batch.result.held) totals.held += 1;
    if (batch.result.blocks.length === 0) break;

    const last = batch.result.blocks[batch.result.blocks.length - 1].num;
    const next = String(last);
    written += await commitPage("chain", stored, next, batch.write);
    stored = next;
    cursor = last;
    totals.blocks += batch.result.blocks.length;
    totals.posts += batch.result.posts;
    totals.deletes += batch.result.deletes;
    totals.likes += batch.result.likes;
    totals.reblogs += batch.result.reblogs;
    if (batch.result.blocks.length < fetched.length) break;
  }

  const durationMs = Math.round(performance.now() - started);
  await finishRun("chain", { completed: cursor >= head.lib, count: written, durationMs });
  return {
    stream: "content",
    read: totals.posts,
    written,
    details: {
      blocks: totals.blocks,
      behind: Math.max(0, head.lib - cursor),
      deletes: totals.deletes,
      likes: totals.likes,
      reblogs: totals.reblogs,
      missing: totals.missing,
      held: totals.held,
      skippedBlocks: plan.skipped,
    },
    hafsql: emptyQueryStats(),
    rpc,
  };
}

/**
 * Reads what one batch of blocks needs (posts by key, like targets) and returns the prefix of the
 * batch that can be committed now and its write. The batch is cut before the block where the post
 * budget runs out, and before the first block of a recent post the node's hivemind does not have yet.
 */
async function prepareBatch(fetched: ChainBlock[], head: ChainHead, remaining: number, firstBatch: boolean, rpc: QueryStats) {
  let blocks = fetched;
  let harvest = harvestBlocks(blocks);
  const cut = budgetCut(blocks, writesOf(harvest), remaining, firstBatch);
  if (cut !== null) {
    blocks = blocksBefore(blocks, cut);
    harvest = harvestBlocks(blocks);
  }
  const posts = blocks.length > 0 ? await readBridgePostsMetered(writesOf(harvest), rpc) : new Map();

  const misses = writesOf(harvest).filter(({ author, permlink }) => !posts.has(contentKey(author, permlink)));
  const recent = misses.filter(({ lastBlock }) => lastBlock > head.lib - HIVEMIND_HOLD_BLOCKS);
  const held = recent.length > 0;
  if (held) {
    blocks = blocksBefore(blocks, Math.min(...recent.map(({ firstBlock }) => firstBlock)));
    harvest = harvestBlocks(blocks);
  }

  const remainingWrites = writesOf(harvest);
  const kept = remainingWrites.flatMap(({ author, permlink }) => {
    const post = posts.get(contentKey(author, permlink));
    return post ? [post] : [];
  });
  const deleted = [...harvest.content.values()].filter(({ last }) => last === "delete");
  const likes = harvest.likes.map(parseLikeOperation).filter((like) => like !== null);
  const targets = [...new Map(likes.map(({ author, permlink }) => [contentKey(author, permlink), { author, permlink }])).values()];
  const createdAt = await chainCommentCreatedAt(targets, rpc);
  const reblogs = harvest.reblogs.map(parseReblogOperation).filter((reblog) => reblog !== null);

  return {
    result: {
      blocks,
      posts: kept.length,
      deletes: deleted.length,
      likes: likes.length,
      reblogs: reblogs.length,
      missing: remainingWrites.length - kept.length,
      held,
    } satisfies BatchResult,
    write: async (tx: Tx) =>
      (await writeChainContent(tx, kept, deleted)) + (await writeLikePage(tx, likes, createdAt)) + (await writeReblogPage(tx, reblogs)),
  };
}

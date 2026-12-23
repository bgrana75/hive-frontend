import { contentKey, isMirroredComment } from "@/domain/content/content";
import { LIKE_CUSTOM_ID } from "@/domain/like/like";
import { REBLOG_INDEXED_IDS } from "@/domain/reblog/reblog";
import type { RawCustomJsonOperation } from "@/lib/hive-operations";

/**
 * What the ingest's block source needs from raw blocks (block_api.get_block_range): the posts and
 * snaps written, edited or deleted, and the like and reblog operations, in chain order (docs/INGEST.md §9).
 * Pure: `chain-blocks.data.ts` reads the blocks, the ingest writes what this returns.
 */

/**
 * The operations kept from a block, in block order; every other operation is dropped by the reader.
 * `position` is the operation's index among all operations of the block's transactions.
 */
export type ChainOperation = { position: number } & (
  | { type: "comment"; author: string; permlink: string; parentAuthor: string }
  | { type: "delete"; author: string; permlink: string }
  | { type: "custom_json"; id: string; requiredPostingAuths: string[]; json: string }
);

export interface ChainBlock {
  num: number;
  /** The block's time (UTC). */
  timestamp: Date;
  operations: ChainOperation[];
}

/** A mirrored post or snap touched in the blocks: its last operation wins. */
export interface TouchedContent {
  author: string;
  permlink: string;
  /** "write" when the last operation was a comment (new or edited), "delete" when it was deleted. */
  last: "write" | "delete";
  /** The block of its first and last operation in the range. */
  firstBlock: number;
  lastBlock: number;
}

export interface BlockHarvest {
  /** Keyed with `contentKey`, in order of first appearance. */
  content: Map<string, TouchedContent>;
  /** custom_json `like` operations, as the likes stream reads them from HafSQL. */
  likes: (RawCustomJsonOperation & { block: number })[];
  /** custom_json operations under the ids hivemind reads reblogs from (`follow`, `reblog`); the reblog parser keeps the reblogs. */
  reblogs: (RawCustomJsonOperation & { block: number })[];
}

/** HAF's operation type id of custom_json (operation ids are block << 32 | position << 8 | type). */
const CUSTOM_JSON_TYPE_ID = BigInt(18);

/**
 * An operation id in HAF's layout for an operation that HafSQL has not numbered: the block, then
 * the operation's position among the block's transaction operations. Orders like HafSQL's ids
 * (HAF also counts virtual operations in the position, which only matters within one block).
 */
export const chainOperationId = (block: number, position: number): string =>
  ((BigInt(block) << BigInt(32)) | (BigInt(position) << BigInt(8)) | CUSTOM_JSON_TYPE_ID).toString();

/**
 * Collects the posts and snaps (the mirror's rule, `isMirroredComment`), the likes and the reblog candidates of `blocks`
 * (in ascending order). An item written and then deleted in the range counts as deleted, and the
 * other way round as written.
 */
export function harvestBlocks(blocks: readonly ChainBlock[]): BlockHarvest {
  const content = new Map<string, TouchedContent>();
  const likes: BlockHarvest["likes"] = [];
  const reblogs: BlockHarvest["reblogs"] = [];
  for (const block of blocks) {
    for (const operation of block.operations) {
      if (operation.type === "custom_json") {
        const into = operation.id === LIKE_CUSTOM_ID ? likes : REBLOG_INDEXED_IDS.includes(operation.id) ? reblogs : null;
        into?.push({
          id: chainOperationId(block.num, operation.position),
          timestamp: block.timestamp,
          requiredPostingAuths: operation.requiredPostingAuths,
          json: operation.json,
          block: block.num,
        });
        continue;
      }
      // A delete names no parent, so every delete is kept; writing it touches only rows the mirror has.
      if (operation.type === "comment" && !isMirroredComment(operation.author, operation.parentAuthor)) continue;
      const key = contentKey(operation.author, operation.permlink);
      const known = content.get(key);
      const last = operation.type === "comment" ? "write" : "delete";
      if (known) {
        known.last = last;
        known.lastBlock = block.num;
      } else {
        content.set(key, { author: operation.author, permlink: operation.permlink, last, firstBlock: block.num, lastBlock: block.num });
      }
    }
  }
  return { content, likes, reblogs };
}

/** The blocks of `blocks` before block `cut` (the range is cut there and read again next run). */
export const blocksBefore = (blocks: readonly ChainBlock[], cut: number): ChainBlock[] => blocks.filter(({ num }) => num < cut);

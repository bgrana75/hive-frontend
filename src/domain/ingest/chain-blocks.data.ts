import "server-only";

import { z } from "zod";

import { chainTimeSchema } from "@/lib/hive-time";
import { hiveRpc } from "@/server/hive-rpc";

import type { ChainBlock, ChainOperation } from "./chain-blocks";
import { BLOCK_SECONDS, type ChainHead } from "./ingest-source";

/**
 * The chain read straight from Hive API nodes for the ingest's block source (docs/INGEST.md §8):
 * the last irreversible block, and blocks by number (block_api.get_block_range). Only the
 * operations the ingest uses are kept; the rest of a block is validated as "some operation" and
 * dropped. Calls are bounded by the caller (a few per run).
 */

const BLOCK_TIMEOUT_MS = 10_000;
const HEAD_TIMEOUT_MS = 5_000;

const headSchema = z.object({
  head_block_number: z.number().int().positive(),
  last_irreversible_block_num: z.number().int().positive(),
  time: chainTimeSchema,
});

/** The chain's last irreversible block and its (estimated) time. Throws when no node answers. */
export async function readChainHead(): Promise<ChainHead> {
  const props = await hiveRpc.call("condenser_api.get_dynamic_global_properties", [], headSchema, { timeoutMs: HEAD_TIMEOUT_MS });
  const behind = props.head_block_number - props.last_irreversible_block_num;
  return {
    lib: props.last_irreversible_block_num,
    libTime: new Date(props.time.getTime() - behind * BLOCK_SECONDS * 1000),
  };
}

const operationSchema = z.object({ type: z.string(), value: z.unknown() });

const commentValue = z.object({ author: z.string(), permlink: z.string(), parent_author: z.string() });
const deleteValue = z.object({ author: z.string(), permlink: z.string() });
const customJsonValue = z.object({ id: z.string(), required_posting_auths: z.array(z.string()), json: z.string() });

/** The operations the ingest keeps (block_api names them `<name>_operation`), in block order. */
function keptOperation({ type, value }: z.infer<typeof operationSchema>, position: number): ChainOperation | null {
  if (type === "comment_operation") {
    const op = commentValue.safeParse(value);
    return op.success ? { type: "comment", position, author: op.data.author, permlink: op.data.permlink, parentAuthor: op.data.parent_author } : null;
  }
  if (type === "delete_comment_operation") {
    const op = deleteValue.safeParse(value);
    return op.success ? { type: "delete", position, author: op.data.author, permlink: op.data.permlink } : null;
  }
  if (type === "custom_json_operation") {
    const op = customJsonValue.safeParse(value);
    return op.success ? { type: "custom_json", position, id: op.data.id, requiredPostingAuths: op.data.required_posting_auths, json: op.data.json } : null;
  }
  return null;
}

const blockSchema = z.object({
  /** The first 8 hex digits of a block id are its number. */
  block_id: z.string().regex(/^[0-9a-f]{40}$/i),
  timestamp: chainTimeSchema,
  transactions: z.array(z.object({ operations: z.array(operationSchema) })),
});

const rangeSchema = z.object({ blocks: z.array(blockSchema) });

/** One block's kept operations, in order; `position` counts every operation of the block's transactions. */
export function toChainBlock(block: z.infer<typeof blockSchema>): ChainBlock {
  const operations = block.transactions
    .flatMap(({ operations }) => operations)
    .flatMap((operation, position) => {
      const kept = keptOperation(operation, position);
      return kept ? [kept] : [];
    });
  return { num: Number.parseInt(block.block_id.slice(0, 8), 16), timestamp: block.timestamp, operations };
}

/**
 * Blocks `from` … `from + count - 1` (fewer when the node has fewer), ascending. One call.
 * Throws when no node answers or a block does not match the schema.
 */
export async function readBlocks(from: number, count: number): Promise<ChainBlock[]> {
  const { blocks } = await hiveRpc.call("block_api.get_block_range", { starting_block_num: from, count }, rangeSchema, {
    timeoutMs: BLOCK_TIMEOUT_MS,
  });
  return blocks.map(toChainBlock).sort((a, b) => a.num - b.num);
}

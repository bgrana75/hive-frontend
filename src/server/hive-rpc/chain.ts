import "server-only";

import { z } from "zod";

import { fromChainTime } from "@/lib/hive-time";

import type { HiveRpcClient } from "./client";

/**
 * The two chain calls the signer gateway needs (docs/AUTH.md §4), on top of the RPC client:
 * the head block (reference block and chain time for a new transaction) and broadcasting a signed
 * transaction. Responses are validated with zod like every RPC read.
 */

const headSchema = z.object({
  head_block_number: z.number().int().nonnegative(),
  head_block_id: z.string().regex(/^[0-9a-f]{40}$/i),
  /** Chain time, UTC without a zone: "2026-12-22T10:00:00". */
  time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/),
});

export interface HeadBlock {
  /** ref_block_num: the head block number's low 16 bits. */
  refBlockNum: number;
  /** ref_block_prefix: bytes 4–7 of the head block id, little-endian. */
  refBlockPrefix: number;
  /** Chain time of the head block. */
  time: Date;
}

/** The reference fields of a transaction from the dynamic global properties (pure; tested). */
export function headBlockRef(props: z.infer<typeof headSchema>): HeadBlock {
  const id = Buffer.from(props.head_block_id, "hex");
  return {
    refBlockNum: props.head_block_number & 0xffff,
    refBlockPrefix: id.readUInt32LE(4),
    time: fromChainTime(props.time),
  };
}

export async function fetchHeadBlock(client: HiveRpcClient): Promise<HeadBlock> {
  return headBlockRef(await client.call("condenser_api.get_dynamic_global_properties", [], headSchema, { timeoutMs: 5_000 }));
}

/**
 * Sends a signed transaction. The node answers once it has validated it (signatures, authority,
 * Resource Credits) and accepted it for the next block; it throws a HiveRpcError (kind "rpc") with
 * the node's message when the chain refuses. Failover may send it to a second node after a
 * timeout: the chain refuses the copy as a duplicate, which the caller treats as accepted.
 */
export async function sendTransaction(client: HiveRpcClient, transaction: unknown): Promise<void> {
  await client.call("condenser_api.broadcast_transaction", [transaction], z.unknown(), { timeoutMs: 10_000 });
}

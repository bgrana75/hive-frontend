import "server-only";

import { env } from "@/config/env";
import { perfTraceEnabled, traced } from "@/server/perf-trace";
import { countChainRead, hiveRpcShareOf } from "@/server/request-access";
import { singleton } from "@/server/singleton";

import { fetchHeadBlock, sendTransaction, type HeadBlock } from "./chain";
import { createHiveRpcClient, type HiveRpcClient } from "./client";

export type { CallOptions, HiveRpcClient, HiveRpcErrorKind, HiveRpcNodeStats, HiveRpcRefusal, HiveRpcStats, RpcParams } from "./client";
export { HiveRpcError } from "./client";
export type { HeadBlock } from "./chain";

/**
 * The Hive RPC gateway: the only place Hive API nodes are called from the server. Reads, plus the
 * head block and broadcast for the server signer (src/server/signer, the only caller of those two);
 * users' own transactions are broadcast in the browser through `src/chain`. Nodes come from
 * HIVE_RPC_NODES.
 *
 * ```ts
 * const props = await hiveRpc.call(
 *   "condenser_api.get_dynamic_global_properties", [], z.object({ head_block_number: z.number() }));
 * const rc = await hiveRpc.call("rc_api.find_rc_accounts", { accounts: [name] }, rcSchema);
 * ```
 */
export const hiveRpc: HiveRpcClient = singleton("hive-rpc", () => {
  const client = createHiveRpcClient({
    nodes: env.HIVE_RPC_NODES,
    limits: {
      maxCallsPerSecond: env.HIVE_RPC_MAX_CALLS_PER_SECOND,
      nodeMaxCallsPerSecond: env.HIVE_RPC_NODE_MAX_CALLS_PER_SECOND,
      nodeMaxConcurrent: env.HIVE_RPC_NODE_MAX_CONCURRENT,
      anonymousMaxCallsPerSecond: env.HIVE_RPC_ANONYMOUS_MAX_CALLS_PER_SECOND,
      anonymousPageMaxCallsPerSecond: env.HIVE_RPC_ANONYMOUS_PAGE_MAX_CALLS_PER_SECOND,
      crawlerMaxCallsPerSecond: env.HIVE_RPC_CRAWLER_MAX_CALLS_PER_SECOND,
    },
    shareOf: () => hiveRpcShareOf(),
  });
  const counted: HiveRpcClient = {
    ...client,
    call: (method, params, schema, options) => {
      if (hiveRpcShareOf() !== "browser") countChainRead("hiveApi", undefined, method);
      return client.call(method, params, schema, options);
    },
  };
  if (!perfTraceEnabled()) return counted;
  return { ...counted, call: (method, params, schema, options) => traced("rpc", method, () => counted.call(method, params, schema, options)) };
});

/** The head block's reference fields and time, for a new transaction (signer gateway only). */
export const getHeadBlock = (): Promise<HeadBlock> => fetchHeadBlock(hiveRpc);

/** Broadcasts a signed transaction (signer gateway only). Throws HiveRpcError when refused. */
export const broadcastTransaction = (transaction: unknown): Promise<void> => sendTransaction(hiveRpc, transaction);

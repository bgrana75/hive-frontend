import "server-only";

import { env } from "@/config/env";
import { singleton } from "@/server/singleton";

import { createHiveRpcClient, type HiveRpcClient } from "./client";

export type { CallOptions, HiveRpcClient, HiveRpcErrorKind, RpcParams } from "./client";
export { HiveRpcError } from "./client";

/**
 * The Hive RPC gateway: the only place Hive API nodes are called from the server. Reads only;
 * broadcasting happens in the browser through `src/chain`. Nodes come from HIVE_RPC_NODES.
 *
 * ```ts
 * const props = await hiveRpc.call(
 *   "condenser_api.get_dynamic_global_properties", [], z.object({ head_block_number: z.number() }));
 * const rc = await hiveRpc.call("rc_api.find_rc_accounts", { accounts: [name] }, rcSchema);
 * ```
 */
export const hiveRpc: HiveRpcClient = singleton("hive-rpc", () =>
  createHiveRpcClient({ nodes: env.HIVE_RPC_NODES }),
);

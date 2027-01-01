/**
 * Public Hive API nodes, the ONE list: the server's default (`HIVE_RPC_NODES` overrides it there,
 * src/config/env.ts), the browser's chain reads and the wallet library's node (src/chain), and the
 * Content-Security-Policy's connect-src (src/domain/security). Each call starts at the next one in
 * turn and fails over to the others. Only full nodes: each answered every API we call
 * (condenser_api, database_api, rc_api, bridge, account_history_api, block_api.get_block_range) when
 * checked on 2027-01-01 (docs/HAFSQL_NOTES.md §16 "Hive API nodes").
 */
export const PUBLIC_HIVE_NODES: readonly string[] = [
  "https://api.hive.blog",
  "https://api.deathwing.me",
  "https://api.syncad.com",
  "https://techcoderx.com",
  "https://rpc.mahdiyari.info",
  "https://api.c0ff33a.uk",
  "https://hiveapi.actifit.io",
  "https://api.openhive.network",
];

/**
 * The HiveAuth relay the wallet library opens a WebSocket to when a reader signs in with HiveAuth
 * (Aioha's built-in default, `HAS_SERVER` in its hiveauth wrapper; it takes no option for it). Kept
 * here so the Content-Security-Policy allows exactly it; check it when upgrading @aioha/aioha.
 */
export const HIVEAUTH_SERVER = "wss://hive-auth.arcange.eu";

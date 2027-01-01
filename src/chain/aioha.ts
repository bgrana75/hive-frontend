import type { Aioha } from "@aioha/aioha";

import { PUBLIC_HIVE_NODES } from "@/config/hive-nodes";
import { SITE } from "@/config/site";

/**
 * The one Aioha instance (browser only), created on first use. Aioha and its dependencies are large
 * (dhive, wax), so they are loaded with a dynamic import when a wallet is first needed, never with
 * the page. Registered wallets: Keychain, Peak Vault, HiveAuth and Ledger (docs/AUTH.md §8 explains
 * why HiveSigner and MetaMask Snap are not). Its Hive API node is the first of PUBLIC_HIVE_NODES with
 * the rest as fallbacks: the one list the Content-Security-Policy's connect-src allows.
 */
let loading: Promise<{ aioha: Aioha }> | null = null;

export function loadAioha(): Promise<{ aioha: Aioha }> {
  loading ??= import("@aioha/aioha").then((module) => {
    const aioha = new module.Aioha();
    const [api, ...fallbacks] = PUBLIC_HIVE_NODES;
    if (api) aioha.setApi(api, fallbacks);
    aioha.registerKeychain();
    aioha.registerPeakVault();
    aioha.registerHiveAuth({ name: SITE.name, description: SITE.url });
    aioha.registerLedger();
    aioha.loadAuth();
    return { aioha };
  });
  return loading;
}

import type { Aioha } from "@aioha/aioha";

import { SITE } from "@/config/site";

/**
 * The one Aioha instance (browser only), created on first use. Aioha and its dependencies are large
 * (dhive, wax), so they are loaded with a dynamic import when a wallet is first needed, never with
 * the page. Registered wallets: Keychain, Peak Vault, HiveAuth and Ledger (docs/AUTH.md §8 explains
 * why HiveSigner and MetaMask Snap are not).
 */
let loading: Promise<{ aioha: Aioha }> | null = null;

export function loadAioha(): Promise<{ aioha: Aioha }> {
  loading ??= import("@aioha/aioha").then((module) => {
    const aioha = new module.Aioha();
    aioha.registerKeychain();
    aioha.registerPeakVault();
    aioha.registerHiveAuth({ name: SITE.name, description: SITE.url });
    aioha.registerLedger();
    aioha.loadAuth();
    return { aioha };
  });
  return loading;
}

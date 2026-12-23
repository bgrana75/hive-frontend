import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";

let memo: string | null = null;

/**
 * The running build's id: the `BUILD_ID` file `next build` writes into `.next` (the server runs
 * from the project folder, `next start`). It versions the service worker and its caches, so every
 * deploy installs a new worker and drops the previous build's cache (docs/PWA.md §3). "dev" when
 * there is no build (`next dev`, tests).
 */
export function buildId(): string {
  if (memo !== null) return memo;
  try {
    memo = readFileSync(join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim() || "dev";
  } catch {
    memo = "dev";
  }
  return memo;
}

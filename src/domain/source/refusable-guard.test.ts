import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The guard for expected refusals (docs/HAFSQL_NOTES.md §16 "Expected refusals"). An error thrown out
 * of a `"use cache"` function is logged by Next.js with its stack even when a caller catches it, so no
 * cached function may reach a gateway (`hafsql.query`, `hiveRpc.call`, `readWithFallback`), directly
 * or through any chain of DAL helpers, except inside `refusable(…)` (or a helper's
 * `nullWhenRefused(…)`), or in a call whose rejection is caught on the spot (`read().catch(…)`).
 *
 * A static reachability check over every top-level function of `src/domain/**\/*.data.ts`, by name
 * (a name used twice counts as one: stricter, never looser). Helpers that catch every error of their
 * reads themselves, and cached functions that catch refusals in their own body, are listed below with
 * the reason; anything else reaching a gateway from a cache fails the test.
 */

const DOMAIN = join(process.cwd(), "src/domain");
const GATEWAY_CALL = /\b(hafsql\.query|hiveRpc\.call|readWithFallback)\s*[<(]/;

/** Helpers that never let a read's error out (checked by hand: keep the reason true). */
const CATCHING_HELPERS: Record<string, string> = {
  originalRows: "post.data.ts: the chain part is in try/catch (cross-posts left out)",
  withCrossPostOriginals: "post.data.ts: only through originalRows",
  readOwnHp: "user.data.ts: try/catch, null Hive Power",
};

/** Cached functions that catch refusals (and outages) in their own body, returning an "unavailable" answer. */
const CATCHING_CACHES: Record<string, string> = {
  cachedUserProfile: "user.data.ts: catches hafsqlOutageOf (reserved, busy, outages) → \"unavailable\"",
  cachedCommentTree: "comment.data.ts: catches hafsqlOutageOf → an empty thread marked degraded",
};

function dataFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return dataFiles(path);
    return entry.name.endsWith(".data.ts") ? [path] : [];
  });
}

/** Index of the parenthesis closing the one at `open`. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && --depth === 0) return i;
  }
  return text.length - 1;
}

/** The body without the reads that cannot throw out of it: `refusable(…)`, `nullWhenRefused(…)`, `x(…).catch(…)`. */
function withoutGuardedReads(body: string): string {
  let text = body;
  for (let match = /\b(?:refusable|nullWhenRefused)\(/.exec(text); match; match = /\b(?:refusable|nullWhenRefused)\(/.exec(text)) {
    const end = closing(text, match.index + match[0].length - 1);
    text = `${text.slice(0, match.index)}GUARDED${text.slice(end + 1)}`;
  }
  let from = 0;
  const call = /\b\w+\(/g;
  for (;;) {
    call.lastIndex = from;
    const match = call.exec(text);
    if (!match) break;
    const end = closing(text, match.index + match[0].length - 1);
    if (text.startsWith(".catch(", end + 1)) {
      text = `${text.slice(0, match.index)}CAUGHT${text.slice(end + 1)}`;
      from = match.index + 6;
    } else from = match.index + match[0].length;
  }
  return text;
}

interface DalFunction {
  file: string;
  name: string;
  body: string;
  cached: boolean;
}

/** Every top-level function: name, body up to its closing brace at column 0, and whether it is cached. */
function functionsOf(file: string, source: string): DalFunction[] {
  return [...source.matchAll(/\n(?:export )?(?:async )?function (\w+)/g)].map((match) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = source.indexOf("\n}\n", start);
    const body = source.slice(start, end === -1 ? undefined : end);
    return { file, name: match[1], body: withoutGuardedReads(body), cached: /^[^{]*\{\s*"use cache";/.test(body) };
  });
}

/** Names of the functions that can reach a gateway unguarded. */
function reachingGateways(functions: readonly DalFunction[]): Set<string> {
  const reach = new Set<string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const fn of functions) {
      if (reach.has(fn.name) || fn.name in CATCHING_HELPERS) continue;
      if (GATEWAY_CALL.test(fn.body) || [...reach].some((name) => new RegExp(`\\b${name}\\(`).test(fn.body))) {
        reach.add(fn.name);
        changed = true;
      }
    }
  }
  return reach;
}

function offendersIn(functions: readonly DalFunction[]): string[] {
  const reach = reachingGateways(functions);
  return functions
    .filter((fn) => fn.cached && !(fn.name in CATCHING_CACHES))
    .flatMap((fn) => {
      const via = [...reach].filter((name) => new RegExp(`\\b${name}\\(`).test(fn.body));
      return GATEWAY_CALL.test(fn.body) || via.length > 0 ? [`${relative(process.cwd(), fn.file)}: ${fn.name}${via.length ? ` (via ${via.sort().join(", ")})` : ""}`] : [];
    });
}

describe("cached reads and gateway refusals", () => {
  it("no cached function reaches a gateway outside refusable, directly or through helpers", () => {
    const functions = dataFiles(DOMAIN).flatMap((file) => functionsOf(file, readFileSync(file, "utf8")));
    expect(offendersIn(functions)).toEqual([]);
  });

  it("sees a raw read in a cache, through a helper, and lets guarded ones pass", () => {
    const source = [
      "",
      "async function helper(key) {\n  return readWithFallback({ name: key });\n}",
      "async function direct() {\n  \"use cache\";\n  return hiveRpc.call(\"m\", [], s);\n}",
      "async function viaHelper() {\n  \"use cache\";\n  cacheLife(X);\n  return helper(\"a\");\n}",
      "async function guarded() {\n  \"use cache\";\n  return refusable(\"x\", () => helper(\"a\"), null);\n}",
      "async function caught() {\n  \"use cache\";\n  return (await helper(\"a\").catch(() => null)) ?? 0;\n}",
      "",
    ].join("\n");
    expect(offendersIn(functionsOf("x.data.ts", source)).map((line) => line.replace(/^.*: /, ""))).toEqual(["direct", "viaHelper (via helper)"]);
  });
});

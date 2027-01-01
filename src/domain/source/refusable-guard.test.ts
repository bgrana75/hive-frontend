import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The guard for expected refusals (docs/HAFSQL_NOTES.md §16 "Expected refusals"): a `"use cache"`
 * function never calls a gateway itself (`hafsql.query`, `hiveRpc.call`, `readWithFallback`); it
 * returns `refusable(name, read, whenRefused)` over a plain reader. An error thrown out of a cache is
 * logged by Next.js with its stack even when a caller catches it, so a raw gateway read in a cache
 * is how a refusal escapes into the service log. Add a new cached read the same way.
 */

const DOMAIN = join(process.cwd(), "src/domain");
const GATEWAY_CALL = /\b(hafsql\.query|hiveRpc\.call|readWithFallback)\s*[<(]/;

function dataFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return dataFiles(path);
    return entry.name.endsWith(".data.ts") ? [path] : [];
  });
}

/** Each `"use cache"` function's name and body (up to the function's closing brace at column 0). */
function cachedFunctions(source: string): { name: string; body: string }[] {
  const found: { name: string; body: string }[] = [];
  for (const match of source.matchAll(/"use cache";/g)) {
    const start = source.lastIndexOf("function ", match.index);
    const name = /^function (\w+)/.exec(source.slice(start))?.[1] ?? "?";
    const end = source.indexOf("\n}\n", match.index);
    found.push({ name, body: source.slice(match.index, end === -1 ? undefined : end) });
  }
  return found;
}

describe("cached reads and gateway refusals", () => {
  it("no cached function calls a gateway directly", () => {
    const offenders = dataFiles(DOMAIN).flatMap((file) =>
      cachedFunctions(readFileSync(file, "utf8"))
        .filter(({ body }) => GATEWAY_CALL.test(body))
        .map(({ name }) => `${relative(process.cwd(), file)}: ${name}`),
    );
    expect(offenders).toEqual([]);
  });

  it("the guard sees a raw gateway read in a cache", () => {
    const source = `async function bad() {\n  "use cache";\n  cacheLife(X);\n  return hiveRpc.call("m", [], s);\n}\n`;
    expect(cachedFunctions(source).filter(({ body }) => GATEWAY_CALL.test(body))).toHaveLength(1);
  });
});

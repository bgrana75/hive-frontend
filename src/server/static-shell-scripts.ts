import "server-only";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The inline scripts of this build's prerendered static shells (`.next/server/app/**\/*.html`), read
 * once per process. With Cache Components a page's static shell is rendered at build time, when there
 * is no request and so no nonce: React's own inline scripts in it (the Suspense reveal runtime
 * `$RB`/`$RV`, `$RC("B:n","S:n")` per boundary, `$RT`) carry none, and the Content-Security-Policy
 * allows them by hash (src/domain/security/content-security-policy.ts). Everything streamed per
 * request carries the request's nonce. Build output only, never user content. Empty outside a build
 * (tests, development), where the nonce and our own scripts' hashes cover everything.
 */

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;

/** The inline scripts in one HTML text that carry no nonce and are scripts (JSON-LD and other data types are not run). */
export function unnoncedInlineScripts(html: string): string[] {
  const scripts: string[] = [];
  for (const [, attributes = "", body = ""] of html.matchAll(SCRIPT)) {
    if (/\bsrc=|\bnonce=/.test(attributes)) continue;
    const type = /\btype="([^"]*)"/.exec(attributes)?.[1];
    if (type && type !== "text/javascript" && type !== "module") continue;
    if (body) scripts.push(body);
  }
  return scripts;
}

function htmlFiles(directory: string): string[] {
  try {
    return readdirSync(directory, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".html"))
      .map((name) => join(directory, name));
  } catch {
    return [];
  }
}

/** Each distinct inline script of the static shells under `root`. */
export function staticShellScripts(root: string): string[] {
  const scripts = new Set<string>();
  for (const file of htmlFiles(root)) {
    for (const script of unnoncedInlineScripts(readFileSync(file, "utf8"))) scripts.add(script);
  }
  return [...scripts];
}

let built: readonly string[] | null = null;

/** This build's shells' inline scripts, read on first use (`next start` runs from the app's folder). */
export function buildShellScripts(): readonly string[] {
  built ??= staticShellScripts(join(process.cwd(), ".next", "server", "app"));
  return built;
}

import { createHash } from "node:crypto";

import { ALL_DOCUMENT_SCRIPTS, ALL_DOCUMENT_STYLES } from "@/components/shell/document-scripts";
import { HIVEAUTH_SERVER, PUBLIC_HIVE_NODES } from "@/config/hive-nodes";
import { THREESPEAK_UPLOAD_HOSTS } from "@/config/threespeak";
import { VIDEO_HOSTS } from "@/config/video";
import { EMBED_FRAME_ORIGINS } from "@/domain/content/embed";
import { IMAGE_PROXY_ORIGIN } from "@/domain/media/media";

/**
 * The Content-Security-Policy of every page, built in ONE place (docs/SECURITY.md). The proxy sets
 * it on each page request with a fresh nonce (Next.js reads the nonce from the request's header and
 * puts it on its own scripts); `CSP_MODE` chooses `off`, `report-only` or `enforce`.
 *
 * Scripts: `'self'` (every script file is ours: Next.js's chunks, the wallet library's), the request's
 * nonce (everything Next.js streams per request), and by hash the inline scripts a prerendered static
 * shell carries without a nonce: our own fixed ones (`ALL_DOCUMENT_SCRIPTS`) and React's
 * (`allowedScriptHashes`). No `'strict-dynamic'`: with Cache Components the static shell's chunk
 * `<script src>` tags are prerendered without a nonce, and `'strict-dynamic'` would refuse them
 * (docs/SECURITY.md "Why not strict-dynamic"). Never `'unsafe-inline'` or `'unsafe-eval'` for scripts
 * (except `'unsafe-eval'` in development, which React needs there). Every host list comes from the
 * config module that owns it, never a copy here.
 */

export type CspMode = "off" | "report-only" | "enforce";

/** The header a mode sends, or null for `off`. */
export const cspHeaderName = (mode: CspMode): string | null =>
  mode === "off" ? null : mode === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";

/** Where browsers send violation reports (same origin; src/app/api/csp-report). */
export const CSP_REPORT_PATH = "/api/csp-report";

/** `'sha256-…'` for one inline script's or style's exact text, as browsers hash it. */
export const scriptHash = (source: string): string => `'sha256-${createHash("sha256").update(source, "utf8").digest("base64")}'`;

const DOCUMENT_SCRIPT_HASHES = ALL_DOCUMENT_SCRIPTS.map(scriptHash);
const DOCUMENT_STYLE_HASHES = ALL_DOCUMENT_STYLES.map(scriptHash);

/**
 * The hashes script-src lists: our own fixed inline scripts, plus the inline scripts of the build's
 * static shells (`shellScripts`: React's, prerendered without a nonce; src/server/static-shell-scripts.ts).
 * Computed once per process by the caller, not per request.
 */
export const allowedScriptHashes = (shellScripts: readonly string[] = []): readonly string[] =>
  unique([...DOCUMENT_SCRIPT_HASHES, ...shellScripts.map(scriptHash)]);

/**
 * `<style>` elements a library inserts by itself, by the hash of their fixed text. sonner 2.0.8
 * (src/components/ui/toast.tsx) inserts an empty `<style>` on import, then fills it with its
 * stylesheet: both states are checked, so both hashes (the empty text's too). A test recomputes the
 * stylesheet's hash from the installed package, so an upgrade that changes it fails `pnpm check`.
 * Next.js's built-in client error page ("Application error", shown after a client crash) renders one
 * fixed `<style>` (`errorThemeCss`) without a nonce: its hash too, checked the same way.
 */
export const LIBRARY_STYLE_HASHES: readonly string[] = [
  "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='",
  "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='",
  "'sha256-Wwucq8eX2r0YFymkQhDXm5hN0+FfSvI3s4JSSaqa4iw='",
];

const originOf = (url: string): string => new URL(url).origin;
const unique = (values: readonly string[]): string[] => [...new Set(values)];

/** The hosts each directive allows besides the page's own origin, derived from their config modules. */
export const CSP_SOURCES = {
  /** Public Hive API nodes (the browser's chain reads, the wallet library), the HiveAuth relay, 3Speak uploads. */
  connect: unique([...PUBLIC_HIVE_NODES.map(originOf), HIVEAUTH_SERVER, ...THREESPEAK_UPLOAD_HOSTS.map(originOf)]),
  /** Every picture goes through the image proxy (src/domain/media/media.ts). */
  img: [IMAGE_PROXY_ORIGIN],
  /** Video files played in place, only from the allow-listed hosts (src/config/video.ts). */
  media: unique(VIDEO_HOSTS.map(({ host }) => `https://${host}`)),
  /** Player iframes a pressed facade opens (src/domain/content/embed.ts). */
  frame: [...EMBED_FRAME_ORIGINS],
} as const;

/** The policy's text for one response. `nonce` is fresh per request (`newCspNonce`). */
export function contentSecurityPolicy({
  nonce,
  development = false,
  scriptHashes = DOCUMENT_SCRIPT_HASHES,
}: {
  nonce: string;
  development?: boolean;
  scriptHashes?: readonly string[];
}): string {
  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    ["script-src", "'self'", `'nonce-${nonce}'`, ...scriptHashes, ...(development ? ["'unsafe-eval'"] : []), "'report-sample'"],
    // Stylesheets are files; Next.js's own inline <style> tags carry the nonce; the offline page's
    // and the toast library's fixed <style> texts are allowed by hash. React's `style` attributes (positions, sizes,
    // progress bars) are attributes, allowed by style-src-attr only.
    ["style-src", "'self'", `'nonce-${nonce}'`, ...DOCUMENT_STYLE_HASHES, ...LIBRARY_STYLE_HASHES, "'report-sample'"],
    ["style-src-attr", "'unsafe-inline'"],
    ["img-src", "'self'", "data:", "blob:", ...CSP_SOURCES.img],
    ["font-src", "'self'"],
    ["connect-src", "'self'", ...CSP_SOURCES.connect],
    ["media-src", "'self'", "blob:", ...CSP_SOURCES.media],
    ["frame-src", ...CSP_SOURCES.frame],
    ["worker-src", "'self'"],
    ["manifest-src", "'self'"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ["report-uri", CSP_REPORT_PATH],
  ];
  return directives.map((directive) => directive.join(" ")).join("; ");
}

/** A fresh nonce: 128 random bits, base64. */
export const newCspNonce = (): string => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");

export interface PagePolicy {
  /** `Content-Security-Policy` or `Content-Security-Policy-Report-Only`. */
  header: string;
  value: string;
}

/**
 * The header one page response carries, with a fresh nonce, or null when the mode is `off`. The proxy
 * sets it on the request too: Next.js reads the nonce from the request's policy header and puts it on
 * its own scripts and styles.
 */
export function pagePolicy(mode: CspMode, development: boolean, scriptHashes?: readonly string[]): PagePolicy | null {
  const header = cspHeaderName(mode);
  return header ? { header, value: contentSecurityPolicy({ nonce: newCspNonce(), development, scriptHashes }) } : null;
}

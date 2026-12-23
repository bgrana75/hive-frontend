import "server-only";

import { headers } from "next/headers";

import { env } from "@/config/env";
import { SITE } from "@/config/site";

/**
 * Facts about the current request that security checks need: where it comes from and which host
 * it was sent to. Server-only; call inside a request (Server Action, Route Handler, render).
 */

/**
 * The client's IP address for rate limiting, or "unknown". Production runs behind Cloudflare and
 * Caddy (CLAUDE.md §10): Cloudflare sets CF-Connecting-IP; otherwise X-Real-IP, otherwise the
 * LAST X-Forwarded-For entry (the one our own proxy appended; earlier entries are client-supplied).
 * A spoofed value can only move a client to another IP bucket; account buckets still apply.
 */
export function clientIpFrom(get: (name: string) => string | null): string {
  const direct = get("cf-connecting-ip") ?? get("x-real-ip");
  if (direct?.trim()) return direct.trim();
  const forwarded = get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean);
  return forwarded?.at(-1) ?? "unknown";
}

export async function clientIp(): Promise<string> {
  const list = await headers();
  return clientIpFrom((name) => list.get(name));
}

/** The host the request was sent to (X-Forwarded-Host first, as Next.js itself does). */
function requestHostFrom(get: (name: string) => string | null): string | null {
  return get("x-forwarded-host")?.split(",")[0]?.trim() || get("host");
}

/**
 * Whether the request's Origin header names the host it was sent to. Next.js already refuses
 * cross-origin Server Action posts; actions that change state check again themselves, so the rule
 * holds even if a request reaches them another way.
 */
export function isSameOriginFrom(get: (name: string) => string | null): boolean {
  const origin = get("origin");
  const host = requestHostFrom(get);
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function isSameOrigin(): Promise<boolean> {
  const list = await headers();
  return isSameOriginFrom((name) => list.get(name));
}

/**
 * The domain written into signed challenges: the public site's host in production (fixed, not taken
 * from the request), the request's host in development (localhost:3400).
 */
export async function authDomain(): Promise<string> {
  if (env.NODE_ENV === "production") return new URL(SITE.url).host;
  const list = await headers();
  return requestHostFrom((name) => list.get(name)) ?? new URL(SITE.url).host;
}

/**
 * The site's origin for absolute URLs we hand to others (the Google redirect URI): the public site
 * in production (fixed, never from the request), the request's host over http in development.
 */
export async function siteOrigin(): Promise<string> {
  if (env.NODE_ENV === "production") return new URL(SITE.url).origin;
  const list = await headers();
  const host = requestHostFrom((name) => list.get(name));
  return host ? `http://${host}` : new URL(SITE.url).origin;
}

/**
 * Whether a GET that starts something (a Google sign-in) was opened from this site or typed in,
 * not triggered by another site (Fetch Metadata: `Sec-Fetch-Site`). Browsers without the header
 * are let through; the flow's `state` check still protects the callback.
 */
export function isNotCrossSiteFrom(get: (name: string) => string | null): boolean {
  const site = get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

export async function isNotCrossSite(): Promise<boolean> {
  const list = await headers();
  return isNotCrossSiteFrom((name) => list.get(name));
}

/** Whether cookies get the Secure flag (and the __Host- prefix): always in production. */
export const SECURE_COOKIES = env.NODE_ENV === "production";

/** One header of the current request, or null (for headers our own proxy sets on a rewrite). */
export async function requestHeader(name: string): Promise<string | null> {
  return (await headers()).get(name);
}

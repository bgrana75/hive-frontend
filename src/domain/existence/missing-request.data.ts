import "server-only";

import { requestHeader } from "@/server/request";

import { isMissingKind, MISSING_HEADER, type MissingKind } from "./existence";

/**
 * Which kind of page the proxy found missing for this request (its not-found rewrite sets
 * MISSING_HEADER), or null for any other unknown URL. Request-time: read inside a Suspense boundary.
 * Kept apart from existence.data.ts so the proxy bundle does not pull in next/headers.
 */
export async function missingKindOfRequest(): Promise<MissingKind | null> {
  const value = await requestHeader(MISSING_HEADER);
  return isMissingKind(value) ? value : null;
}

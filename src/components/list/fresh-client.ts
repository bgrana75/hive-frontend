import type { FreshItem, FreshList } from "@/domain/feed/fresh";

export type FreshAnswer<P> = { items: FreshItem[]; page?: P };

/**
 * Asks `/api/lists/fresh` for a list's first page now: its items' keys and times (the check), or with
 * `withPage` the whole page (the reader pressed). Null on any failure (logged out, rate limited,
 * unavailable, cancelled): the list just stays as it is.
 */
export async function fetchFreshList<P>(list: FreshList, withPage: boolean, signal?: AbortSignal): Promise<FreshAnswer<P> | null> {
  try {
    const response = await fetch("/api/lists/fresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ list, page: withPage }),
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("items" in body) || !Array.isArray(body.items)) return null;
    return body as FreshAnswer<P>;
  } catch {
    return null;
  }
}

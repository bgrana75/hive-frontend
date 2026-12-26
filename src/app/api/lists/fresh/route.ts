import { freshRequestSchema, isPersonalFreshList } from "@/domain/feed/fresh";
import { readFreshList } from "@/domain/feed/fresh.data";

const STATUS = { "forbidden-origin": 403, "not-logged-in": 401, "rate-limited": 429, unavailable: 503 } as const;

/**
 * "Is there anything newer?" for a list on screen (the "New posts" pill, src/components/list): POST
 * `{ list, page }` → `{ items: [{ key, at }] }`, the list's first page now as keys and times, and with
 * `page: true` (the reader pressed the pill, or pulled to refresh) the whole page as `page`. Public
 * lists answer from the same cached first page every reader shares; Following and For you check the
 * origin and the session and are rate limited per account (`readFreshList`). A POST, so the browser
 * can cancel it (it does when the reader leaves the page) and nothing caches it on the way.
 */
export async function POST(request: Request) {
  const parsed = freshRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid-input" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const { list, page } = parsed.data;
  const result = await readFreshList(list, page);
  if (result.status !== "ok") {
    return Response.json({ error: result.status }, { status: STATUS[result.status], headers: { "Cache-Control": "no-store" } });
  }
  const cache = isPersonalFreshList(list) ? "private, no-store" : "no-store";
  return Response.json({ items: result.items, ...(result.page ? { page: result.page } : {}) }, { headers: { "Cache-Control": cache } });
}

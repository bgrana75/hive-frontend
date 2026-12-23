import { getViewerCommunities } from "@/domain/viewer/viewer.data";

const STATUS = { "not-logged-in": 401, "rate-limited": 429, unavailable: 503 } as const;

/**
 * The communities the logged-in viewer joined, by title: GET → `{ communities: CommunitySummary[] }`.
 * 401 when logged out, 503 when HafSQL could not answer. Per user, so never cached; read by the
 * browser for the "Your communities" lists (public pages stay cacheable).
 */
export async function GET() {
  const result = await getViewerCommunities();
  if (result.status !== "ok") {
    return Response.json({ error: result.status }, { status: STATUS[result.status], headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ communities: result.communities }, { headers: { "Cache-Control": "private, no-store" } });
}

import { getViewerState } from "@/domain/viewer/viewer.data";
import { viewerStateRequestSchema } from "@/domain/viewer/viewer";

/**
 * The logged-in viewer's votes, follows and community subscriptions for what a page shows, in one
 * request: POST `{ votes?: [{ author, permlink }], follows?: [name], communities?: [name] }` →
 * `{ votes, follows, communities }`, each part null when it could not be read. 401 when logged out.
 * Public pages stay cached; this per-user part is fetched by the browser (likes have their own
 * endpoint, `/api/likes/state`, read from our database only).
 */
export async function POST(request: Request) {
  const parsed = viewerStateRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid-input" }, { status: 400 });
  const result = await getViewerState(parsed.data);
  if (result.status !== "ok") {
    const status = result.status === "not-logged-in" ? 401 : 429;
    return Response.json({ error: result.status }, { status, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json(result.state, { headers: { "Cache-Control": "private, no-store" } });
}

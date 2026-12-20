import { z } from "zod";

import { likeTargetSchema, MAX_LIKE_STATE_TARGETS } from "@/domain/like/like";
import { getLikeStatesForViewer } from "@/domain/like/like-viewer.data";

const bodySchema = z.object({ targets: z.array(likeTargetSchema).min(1).max(MAX_LIKE_STATE_TARGETS) });

/**
 * The logged-in viewer's like state for the items on a page, in one request: POST
 * `{ targets: [{ author, permlink }] }` → `{ states: { "<author>/<permlink>": { liked, count } } }`.
 * 401 when logged out. Public pages stay cached; this per-user part is fetched by the browser.
 */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid-input" }, { status: 400 });
  const result = await getLikeStatesForViewer(parsed.data.targets);
  if (result.status !== "ok") {
    const status = result.status === "not-logged-in" ? 401 : 429;
    return Response.json({ error: result.status }, { status, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ states: result.states }, { headers: { "Cache-Control": "private, no-store" } });
}

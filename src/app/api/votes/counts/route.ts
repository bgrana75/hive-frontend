import { contentKey } from "@/domain/content/content";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import { voteCountsRequestSchema } from "@/domain/vote/vote";
import { getVoteCounts } from "@/domain/vote/vote.data";

/**
 * The vote counts of the items on a page (the number next to the vote arrows), in one request:
 * POST `{ targets: [{ author, permlink }] }` (at most 100) → `{ counts: { "<author>/<permlink>": n } }`.
 * Public chain data, counted per account or IP (`voteCounts`); 429 over the limit. Logged out the
 * counts come only from a signed-in reader's cached answer (HafSQL is for signed-in readers, and no
 * other source has them): otherwise `{ counts: null }` with 200, kept by the browser for a few
 * minutes, and the badges show no number. 503 when HafSQL did not answer. Pages stay cached; the
 * browser asks after first paint, beside the viewer-state batch.
 */
export async function POST(request: Request) {
  const parsed = voteCountsRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid-input" }, { status: 400 });
  try {
    if (!(await hitRequesterRateLimit("voteCounts")).allowed) {
      return Response.json({ error: "rate-limited" }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
    // Sorted and without repeats: the list is the cache key, the same for everyone on a feed page.
    const targets = [...new Map(parsed.data.targets.map((target) => [contentKey(target.author, target.permlink), target])).entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, target]) => target);
    const counts = await getVoteCounts(targets);
    // Null: HafSQL refused the read (an anonymous reader with no signed-in answer cached, or busy).
    if (counts === null) return Response.json({ counts: null }, { headers: { "Cache-Control": "private, max-age=300" } });
    return Response.json({ counts }, { headers: { "Cache-Control": "private, max-age=30" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

import { contentKey } from "@/domain/content/content";
import { hitRequesterRateLimit } from "@/domain/rate-limit/requester.data";
import { voteCountsRequestSchema } from "@/domain/vote/vote";
import { getVoteCounts } from "@/domain/vote/vote.data";

/**
 * The vote counts of the items on a page (the number next to the vote arrows), in one request:
 * POST `{ targets: [{ author, permlink }] }` (at most 100) → `{ counts: { "<author>/<permlink>": n } }`.
 * Public chain data: works logged out, counted per account or IP (`voteCounts`); 429 over the limit,
 * 503 when HafSQL did not answer (the badges then show no count). Pages stay cached; the browser
 * asks after first paint, beside the viewer-state batch.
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
    return Response.json({ counts: await getVoteCounts(targets) }, { headers: { "Cache-Control": "private, max-age=30" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

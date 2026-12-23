import { searchQueryOf } from "@/domain/search/search";
import { allowSearch, getSearchSuggestions } from "@/domain/search/search.data";

const EMPTY = { communities: [], people: [], topics: [] };

/**
 * The header search box's suggestions: GET `?q=…` → `SearchSuggestions` (a few communities, people
 * and topics). A GET Route Handler, not a Server Action, so the browser can cancel a request that
 * typing made stale and send the next at once. Public data, counted per account or IP
 * (`searchSuggest`); 429 when over the limit. A text shorter than the minimum gets nothing and
 * costs nothing. The browser may reuse an answer for 30 seconds. The text is never logged. Never
 * throws: when the limit cannot be checked the answer is a 503 (the box says suggestions failed),
 * and each kind of suggestion fails on its own (`getSearchSuggestions`).
 */
export async function GET(request: Request) {
  const query = searchQueryOf(new URL(request.url).searchParams.get("q"));
  if (query.status !== "ok") return Response.json(EMPTY, { headers: { "Cache-Control": "no-store" } });
  try {
    if (!(await allowSearch("searchSuggest"))) {
      return Response.json({ error: "rate-limited" }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
    const suggestions = await getSearchSuggestions(query.text);
    return Response.json(suggestions, { headers: { "Cache-Control": "private, max-age=30" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

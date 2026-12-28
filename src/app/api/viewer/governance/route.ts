import { getViewerGovernance } from "@/domain/governance/governance.data";

const STATUS = { "not-logged-in": 401, "rate-limited": 429, unavailable: 503 } as const;

/**
 * The logged-in viewer's governance state: GET → `{ governance: ViewerGovernance }` (witness votes,
 * proxy, proposal votes). 401 when logged out, 503 when the chain could not answer. Per user, so
 * never cached here; read by the browser on the governance pages only, so those stay cacheable.
 */
export async function GET() {
  const result = await getViewerGovernance();
  if (result.status !== "ok") {
    return Response.json({ error: result.status }, { status: STATUS[result.status], headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ governance: result.governance }, { headers: { "Cache-Control": "private, no-store" } });
}

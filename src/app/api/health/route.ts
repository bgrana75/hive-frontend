import { getSystemHealth } from "@/domain/system/system.data";

/** Gateway health as JSON: status and timings only. 503 when a configured gateway is failing. */
export async function GET() {
  const health = await getSystemHealth();
  return Response.json(health, {
    status: health.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}

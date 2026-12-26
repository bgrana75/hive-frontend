import { healthHttpStatus } from "@/domain/system/system";
import { getSystemHealth } from "@/domain/system/system.data";

/** Gateway health as JSON: status and timings only. 503 only when a configured gateway is failing (`healthHttpStatus`). */
export async function GET() {
  const health = await getSystemHealth();
  return Response.json(health, {
    status: healthHttpStatus(health),
    headers: { "Cache-Control": "no-store" },
  });
}

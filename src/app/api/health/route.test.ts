import { describe, expect, it, vi } from "vitest";

import type { GatewayHealth, SystemHealth } from "@/domain/system/system";

const m = vi.hoisted(() => ({ getSystemHealth: vi.fn() }));
vi.mock("@/domain/system/system.data", () => m);

import { GET } from "./route";

const ok: GatewayHealth = { status: "ok", latencyMs: 10 };
const failing: GatewayHealth = { status: "failing", latencyMs: 5000 };

const ingest = {
  source: "hafsql" as const,
  chainRunAt: null,
  behindBlocks: 0,
  behindSeconds: 0,
  caughtUpAt: null,
  newestContentAt: "2026-12-26T01:09:57.000Z",
  newestContentAgeSeconds: 55_800,
  hafsqlCommentsAgeSeconds: 10,
  contentStale: true,
};

const health = (hiveRpc: GatewayHealth, contentStale: boolean): SystemHealth => ({
  status: hiveRpc.status === "failing" || contentStale ? "degraded" : "ok",
  checkedAt: "2026-12-26T16:47:00.000Z",
  gateways: { hafsql: ok, hiveRpc, database: ok },
  fallback: { forced: false, active: false, total: 0, lastAt: null, reads: {}, ingest: { ...ingest, contentStale } },
  accountCreation: { enabled: false, tokens: null },
});

describe("GET /api/health", () => {
  it("answers 200 with the stale alarm in the body when the mirror is stale but every gateway answers (2026-12-26)", async () => {
    m.getSystemHealth.mockResolvedValueOnce(health(ok, true));
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("degraded");
    expect(body.fallback.ingest.contentStale).toBe(true);
    expect(body.fallback.ingest.newestContentAgeSeconds).toBe(55_800);
  });

  it("answers 200 and ok when everything is fresh", async () => {
    m.getSystemHealth.mockResolvedValueOnce(health(ok, false));
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("ok");
  });

  it("answers 503 when a gateway is failing, stale or not", async () => {
    m.getSystemHealth.mockResolvedValueOnce(health(failing, false));
    expect((await GET()).status).toBe(503);
    m.getSystemHealth.mockResolvedValueOnce(health(failing, true));
    expect((await GET()).status).toBe(503);
  });
});

import { describe, expect, it } from "vitest";

import { healthHttpStatus, overallStatus, type GatewayHealth } from "./system";

const ok: GatewayHealth = { status: "ok", latencyMs: 10 };
const off: GatewayHealth = { status: "not-configured", latencyMs: null };
const failing: GatewayHealth = { status: "failing", latencyMs: 5000 };

describe("overallStatus", () => {
  it("is ok when nothing is failing, even if a gateway is not configured", () => {
    expect(overallStatus({ hafsql: ok, hiveRpc: ok, database: off })).toBe("ok");
  });

  it("is degraded when any gateway is failing", () => {
    expect(overallStatus({ hafsql: ok, hiveRpc: failing, database: off })).toBe("degraded");
  });

  it("is degraded when the mirror has gone stale, even with every gateway answering (2026-12-26)", () => {
    const ingest = {
      source: "hafsql" as const,
      chainRunAt: null,
      behindBlocks: 0,
      behindSeconds: 0,
      caughtUpAt: null,
      newestContentAt: null,
      newestContentAgeSeconds: 55_800,
      hafsqlCommentsAgeSeconds: 10,
      contentStale: true,
    };
    expect(overallStatus({ hafsql: ok, hiveRpc: ok, database: ok }, ingest)).toBe("degraded");
    expect(overallStatus({ hafsql: ok, hiveRpc: ok, database: ok }, { ...ingest, contentStale: false })).toBe("ok");
  });
});

describe("healthHttpStatus", () => {
  it("is 503 only when a gateway is failing; not-configured gateways and a stale mirror never change it", () => {
    expect(healthHttpStatus({ gateways: { hafsql: ok, hiveRpc: ok, database: off } })).toBe(200);
    expect(healthHttpStatus({ gateways: { hafsql: failing, hiveRpc: ok, database: ok } })).toBe(503);
  });
});

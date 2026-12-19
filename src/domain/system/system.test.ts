import { describe, expect, it } from "vitest";

import { overallStatus, type GatewayHealth } from "./system";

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
});

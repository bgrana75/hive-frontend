/** Health of one outside dependency. No hostnames, errors or settings: status and timing only. */
export type GatewayStatus = "ok" | "not-configured" | "failing";

export interface GatewayHealth {
  status: GatewayStatus;
  /** Round-trip time of the check in whole milliseconds; null when it was not run. */
  latencyMs: number | null;
}

export interface SystemHealth {
  /** "degraded" when any gateway is failing. A gateway that is not configured is not a failure. */
  status: "ok" | "degraded";
  checkedAt: string;
  gateways: {
    hafsql: GatewayHealth;
    hiveRpc: GatewayHealth;
    database: GatewayHealth;
  };
}

export function overallStatus(gateways: SystemHealth["gateways"]): SystemHealth["status"] {
  return Object.values(gateways).some((gateway) => gateway.status === "failing") ? "degraded" : "ok";
}

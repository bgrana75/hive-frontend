/**
 * Live checks against the configured HafSQL node and Hive API nodes. Run with
 * `pnpm test:integration`; never part of `pnpm check`. The public HafSQL node is one person's
 * shared server: keep this to a few light, indexed queries.
 */
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { assetSchema } from "@/domain/asset/asset";

import { hafsql, missingHafsqlConfig } from "./hafsql";
import { hiveRpc } from "./hive-rpc";

const SNAPS_COMMUNITY = "hive-124838";

describe.skipIf(missingHafsqlConfig().length > 0)("hafsql (live)", () => {
  afterAll(() => hafsql.end());

  it("reads the latest block by primary key", async () => {
    const rows = await hafsql.query<{ block_num: number }>(
      "SELECT block_num FROM hafsql.dynamic_global_properties ORDER BY block_num DESC LIMIT 1",
    );
    expect(rows[0].block_num).toBeGreaterThan(100_000_000);
  });

  it("parses zone-less timestamps as UTC and keeps bigint, numeric and date exact", async () => {
    const [row] = await hafsql.query<{
      naive_utc: Date;
      with_zone: Date;
      fixed: Date;
      op_id: string;
      amount: string;
      day: string;
    }>(
      `SELECT (now() AT TIME ZONE 'utc')               AS naive_utc,
              now()                                  AS with_zone,
              '2026-12-19 18:46:03'::timestamp       AS fixed,
              483907067522842632::bigint             AS op_id,
              353670023313.251247::numeric           AS amount,
              '2026-12-19'::date                     AS day`,
    );
    expect(Math.abs(row.naive_utc.getTime() - row.with_zone.getTime())).toBeLessThan(1_000);
    expect(row.fixed.toISOString()).toBe("2026-12-19T18:46:03.000Z");
    expect(row.op_id).toBe("483907067522842632");
    expect(row.amount).toBe("353670023313.251247");
    expect(row.day).toBe("2026-12-19");
  });

  it("enforces the per-query statement timeout behind the transaction pooler", async () => {
    await expect(
      hafsql.query("SELECT count(*) FROM generate_series(1, 50000000)", [], {
        timeoutMs: 200,
        maxAttempts: 1,
      }),
    ).rejects.toMatchObject({ code: "57014" });
  });

  it("reads a hivemind timestamp that matches the Hive API (UTC)", async () => {
    const [community] = await hafsql.query<{ created_at: Date }>(
      "SELECT created_at FROM hivemind_app.hive_communities WHERE name = $1",
      [SNAPS_COMMUNITY],
    );
    const fromApi = await hiveRpc.call(
      "bridge.get_community",
      { name: SNAPS_COMMUNITY },
      z.object({ created_at: z.string() }),
    );
    expect(community.created_at.toISOString().slice(0, 19)).toBe(
      fromApi.created_at.replace(" ", "T").slice(0, 19),
    );
  });
});

describe("hive-rpc (live)", () => {
  it("parses assets in both formats to the same vesting ratio", async () => {
    const legacy = await hiveRpc.call(
      "condenser_api.get_dynamic_global_properties",
      [],
      z.object({ total_vesting_fund_hive: assetSchema, total_vesting_shares: assetSchema }),
    );
    const nai = await hiveRpc.call(
      "database_api.get_dynamic_global_properties",
      {},
      z.object({ total_vesting_fund_hive: assetSchema, total_vesting_shares: assetSchema }),
    );
    const ratio = (props: typeof legacy) =>
      props.total_vesting_shares.amount / props.total_vesting_fund_hive.amount;

    expect(legacy.total_vesting_shares.symbol).toBe("VESTS");
    // VESTS per HIVE is about 1 600 (skill §4); off by 1 000× would mean a precision bug.
    expect(ratio(legacy)).toBeGreaterThan(1_000);
    expect(ratio(legacy)).toBeLessThan(3_000);
    expect(ratio(nai) / ratio(legacy)).toBeCloseTo(1, 3);
  });

  it("calls rc_api with object params", async () => {
    const result = await hiveRpc.call(
      "rc_api.find_rc_accounts",
      { accounts: ["hiveio"] },
      z.object({ rc_accounts: z.array(z.object({ account: z.string() })) }),
    );
    expect(result.rc_accounts[0]?.account).toBe("hiveio");
  });
});

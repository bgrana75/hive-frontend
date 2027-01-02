import { vestingGlobalsSchema, vestingRatioOf, type VestingRatio } from "@/domain/asset/asset";
import {
  HAFBE_VOTER_SORT,
  hafbeVotersSchema,
  toWitnessVotersPage,
  voterPageOf,
  WITNESS_VOTERS_PAGE_SIZE,
  type WitnessVoterSort,
  type WitnessVotersPage,
} from "@/domain/governance/witness-voters";

import { hafbeApi, type HafbeApi } from "./hafbe-api";
import { hiveApi, type HiveApi } from "./hive-api";

/**
 * Governance read by the reader's browser (docs/HAFSQL_NOTES.md §19, §20): nothing here reaches our
 * server, so any reader, logged in or not, costs it nothing.
 */

/** The share price changes slowly: one read per tab per 5 minutes. */
const RATIO_TTL_MS = 5 * 60_000;
let ratioRead: { at: number; value: Promise<VestingRatio> } | null = null;

/** VESTS → HP for the browser's reads (`get_dynamic_global_properties`). */
export function readVestingRatio(api: HiveApi = hiveApi(), now = Date.now()): Promise<VestingRatio> {
  if (ratioRead && now - ratioRead.at < RATIO_TTL_MS) return ratioRead.value;
  const value = api.call("condenser_api.get_dynamic_global_properties", [], vestingGlobalsSchema).then(vestingRatioOf);
  ratioRead = { at: now, value };
  value.catch(() => {
    if (ratioRead?.value === value) ratioRead = null;
  });
  return value;
}

/** One page of the accounts voting for `witness`, heaviest (own + proxied stake) or newest first. */
export async function readWitnessVoters(
  witness: string,
  sort: WitnessVoterSort,
  cursor: string | null,
  apis: { hafbe?: HafbeApi; hive?: HiveApi } = {},
): Promise<WitnessVotersPage> {
  const page = voterPageOf(cursor);
  const [body, ratio] = await Promise.all([
    (apis.hafbe ?? hafbeApi()).get(
      `/witnesses/${encodeURIComponent(witness)}/voters`,
      { page, "page-size": WITNESS_VOTERS_PAGE_SIZE, sort: HAFBE_VOTER_SORT[sort], direction: "desc" },
      hafbeVotersSchema,
    ),
    readVestingRatio(apis.hive),
  ]);
  return toWitnessVotersPage(body, page, ratio, new Date().toISOString());
}

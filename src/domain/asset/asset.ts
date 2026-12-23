import { z } from "zod";

/**
 * Hive assets (HIVE, HBD, VESTS): the one place a chain amount is parsed. Pure; runs on the server
 * and in the browser. Hive API nodes return amounts in two formats:
 *
 * - legacy string: `"227945.374 HIVE"` (condenser_api)
 * - asset object:  `{ amount: "227945374", precision: 3, nai: "@@000000021" }` (database_api and
 *   newer nodes), where `amount` is an integer count of the smallest unit.
 *
 * Forgetting to divide the object form by 10^precision is the classic bug: HIVE and HBD come out
 * 1 000 times too large, VESTS 1 000 000 times (hafsql-hive skill §7).
 */

export type AssetSymbol = "HIVE" | "HBD" | "VESTS";

export interface Asset {
  symbol: AssetSymbol;
  /** Decimal places of the symbol: 3 for HIVE and HBD, 6 for VESTS. */
  precision: number;
  /** Exact integer count of the smallest unit, as text (may exceed Number.MAX_SAFE_INTEGER). */
  units: string;
  /** The amount in whole units. A double: exact to about 15 significant digits. */
  amount: number;
}

interface AssetSpec {
  symbol: AssetSymbol;
  precision: number;
  nai: string;
}

const ASSETS: readonly AssetSpec[] = [
  { symbol: "HIVE", precision: 3, nai: "@@000000021" },
  { symbol: "HBD", precision: 3, nai: "@@000000013" },
  { symbol: "VESTS", precision: 6, nai: "@@000000037" },
];

const BY_SYMBOL = new Map(ASSETS.map((spec) => [spec.symbol as string, spec]));
const BY_NAI = new Map(ASSETS.map((spec) => [spec.nai, spec]));

export class AssetParseError extends Error {
  constructor(value: unknown, reason: string) {
    super(`Invalid Hive asset ${JSON.stringify(value)}: ${reason}`);
    this.name = "AssetParseError";
  }
}

function build(spec: AssetSpec, units: bigint): Asset {
  const negative = units < BigInt(0);
  const digits = (negative ? -units : units).toString().padStart(spec.precision + 1, "0");
  const whole = digits.slice(0, digits.length - spec.precision);
  const fraction = digits.slice(digits.length - spec.precision);
  return {
    symbol: spec.symbol,
    precision: spec.precision,
    units: units.toString(),
    amount: Number(`${negative ? "-" : ""}${whole}.${fraction}`),
  };
}

const LEGACY = /^(-?)(\d+)(?:\.(\d+))? ([A-Z]+)$/;

function parseLegacy(value: string): Asset {
  const match = LEGACY.exec(value.trim());
  if (!match) throw new AssetParseError(value, 'expected "<amount> <SYMBOL>"');
  const [, sign, whole, fraction = "", symbol] = match;
  const spec = BY_SYMBOL.get(symbol);
  if (!spec) throw new AssetParseError(value, `unknown symbol ${symbol}`);
  if (fraction.length > spec.precision) {
    throw new AssetParseError(value, `${symbol} has ${spec.precision} decimal places`);
  }
  const units = BigInt(`${sign}${whole}${fraction.padEnd(spec.precision, "0")}`);
  return build(spec, units);
}

const assetObjectSchema = z.object({
  amount: z.union([z.string().regex(/^-?\d+$/), z.number().int()]),
  precision: z.number().int(),
  nai: z.string(),
});

function parseObject(value: unknown): Asset {
  const parsed = assetObjectSchema.safeParse(value);
  if (!parsed.success) throw new AssetParseError(value, "expected { amount, precision, nai }");
  const { amount, precision, nai } = parsed.data;
  const spec = BY_NAI.get(nai);
  if (!spec) throw new AssetParseError(value, `unknown nai ${nai}`);
  if (precision !== spec.precision) {
    throw new AssetParseError(value, `${spec.symbol} precision is ${spec.precision}, got ${precision}`);
  }
  return build(spec, BigInt(amount));
}

/** Parses either asset format. Throws `AssetParseError` on anything else. */
export function parseAsset(value: unknown): Asset {
  return typeof value === "string" ? parseLegacy(value) : parseObject(value);
}

/** zod schema for an asset field in an API response; the output is a parsed `Asset`. */
export const assetSchema = z.unknown().transform((value, ctx): Asset => {
  try {
    return parseAsset(value);
  } catch (error) {
    ctx.addIssue({ code: "custom", message: error instanceof Error ? error.message : String(error) });
    return z.NEVER;
  }
});

/**
 * VESTS as Hive Power. `vestsPerHive` is HafSQL's `dynamic_global_properties.vests_per_hive` (VESTS per
 * HIVE, so divide: hafsql-hive skill §4). Both in whole units. NaN or a zero rate gives 0.
 */
export function vestsToHp(vests: number, vestsPerHive: number): number {
  return vestsPerHive > 0 && Number.isFinite(vests) ? vests / vestsPerHive : 0;
}

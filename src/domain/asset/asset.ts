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

// ---------------------------------------------------------------------------------------------
// Exact amounts (money): integer units as bigint, never floats. The one helper every amount the
// user types or the app sends goes through (wallet forms, operation builders).

/** Decimal places of a symbol: 3 for HIVE and HBD, 6 for VESTS. */
export const precisionOf = (symbol: AssetSymbol): number => (BY_SYMBOL.get(symbol) as AssetSpec).precision;

/** Exact integer units of a parsed asset. */
export const unitsOf = (asset: Pick<Asset, "units">): bigint => BigInt(asset.units);

/** Integer units as a fixed-point decimal text with exactly `precision` places: 1500n, 3 → "1.500". */
export function formatUnits(units: bigint, precision: number): string {
  const negative = units < BigInt(0);
  const digits = (negative ? -units : units).toString().padStart(precision + 1, "0");
  const whole = digits.slice(0, digits.length - precision);
  const fraction = digits.slice(digits.length - precision);
  return `${negative ? "-" : ""}${whole}${precision > 0 ? `.${fraction}` : ""}`;
}

/** The chain's legacy asset text, exactly as operations carry it: 1000n, "HIVE" → "1.000 HIVE"; VESTS with 6 places. */
export function formatAsset(units: bigint, symbol: AssetSymbol): string {
  return `${formatUnits(units, precisionOf(symbol))} ${symbol}`;
}

/** An amount for people to read, with thousands separators: 1234500n, 3, "en" → "1,234.500". */
export function formatUnitsForDisplay(units: bigint, precision: number, locale: string): string {
  const [whole, fraction] = formatUnits(units < BigInt(0) ? -units : units, precision).split(".");
  const grouped = new Intl.NumberFormat(locale, { useGrouping: true }).format(BigInt(whole));
  const decimal = new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === "decimal")?.value ?? ".";
  return `${units < BigInt(0) ? "-" : ""}${grouped}${fraction === undefined ? "" : `${decimal}${fraction}`}`;
}

export type AmountInputError = "empty" | "format" | "precision" | "zero";
export type AmountInputResult = { ok: true; units: bigint } | { ok: false; error: AmountInputError };

const AMOUNT_INPUT = /^(\d+)(?:\.(\d*))?$|^\.(\d+)$/;

/**
 * What the user typed in an amount field, as exact integer units of a symbol with `precision`
 * places. No rounding, ever: more decimals than the asset has is an error, not a silent cut.
 * Accepts "1", "1.5", "1.500", "0.001", ".5"; spaces around are ignored; refuses signs, commas,
 * exponents and anything else ("format"), and 0 ("zero").
 */
export function parseAmountInput(text: string, precision: number): AmountInputResult {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, error: "empty" };
  const match = AMOUNT_INPUT.exec(trimmed);
  if (!match) return { ok: false, error: "format" };
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? match[3] ?? "";
  if (fraction.length > precision) return { ok: false, error: "precision" };
  const units = BigInt(`${whole}${fraction.padEnd(precision, "0")}`);
  if (units === BigInt(0)) return { ok: false, error: "zero" };
  return { ok: true, units };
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
 * The share price of Hive Power: the chain's `total_vesting_fund_hive` and `total_vesting_shares`, as
 * integer units (milli-HIVE, micro-VESTS). The ONE VESTS ↔ HP conversion is the pair below, exact
 * integer maths, floored (hafsql-hive skill §4: VESTS per HIVE is shares / fund).
 */
export interface VestingRatio {
  fundUnits: string;
  sharesUnits: string;
}

/** The two fields of `get_dynamic_global_properties` the share price is made of (server and browser reads). */
export const vestingGlobalsSchema = z.object({ total_vesting_fund_hive: assetSchema, total_vesting_shares: assetSchema });

/** The share price from those fields. */
export const vestingRatioOf = (globals: z.infer<typeof vestingGlobalsSchema>): VestingRatio => ({
  fundUnits: globals.total_vesting_fund_hive.units,
  sharesUnits: globals.total_vesting_shares.units,
});

/** micro-VESTS → milli-HIVE (HP), floored. */
export function vestsToHp(vests: bigint, ratio: VestingRatio): bigint {
  const shares = BigInt(ratio.sharesUnits);
  if (shares <= BigInt(0)) return BigInt(0);
  return (vests * BigInt(ratio.fundUnits)) / shares;
}

/** milli-HIVE (HP) → micro-VESTS, floored: delegating or powering down "100 HP" never uses more than 100 HP of VESTS. */
export function hpToVests(hp: bigint, ratio: VestingRatio): bigint {
  const fund = BigInt(ratio.fundUnits);
  if (fund <= BigInt(0)) return BigInt(0);
  return (hp * BigInt(ratio.sharesUnits)) / fund;
}

/**
 * A decimal amount as text (HafSQL `numeric`, e.g. "1626.488851", "12.5") → integer units of
 * `precision` places, exactly; extra places are cut (amounts on chain never have them).
 */
export function decimalTextToUnits(text: string, precision: number): bigint {
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(text.trim());
  if (!match) throw new AssetParseError(text, "expected a decimal amount");
  const [, sign, whole, fraction = ""] = match;
  const units = BigInt(`${whole}${fraction.padEnd(precision, "0").slice(0, precision)}`);
  return sign ? -units : units;
}

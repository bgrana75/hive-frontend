import { ACCOUNT_NAME_MAX_LENGTH, ACCOUNT_NAME_MIN_LENGTH, isAccountName } from "@/domain/content/hive-identifiers";

/**
 * Which names the app creates for people (docs/AUTH.md §10 "Choosing a name"). Pure. Two layers:
 *
 * 1. The chain's own rule (`isAccountName`, hived's `check_account_name`), with the reason a name
 *    breaks it, for the form's live message.
 * 2. Our policy on top, stricter on purpose (a free account must not be usable to impersonate):
 *    - no dots: `alice.pay` reads as something run by `alice`;
 *    - no two hyphens in a row (`hive--io` is hard to tell from `hive-io`);
 *    - not one of the RESERVED names, nor a name that differs from one only by look-alike
 *      characters (`h1ve`, `peak-d`, `ecencу` folded as below);
 *    - not containing an IMPERSONATION_STEM anywhere (our own brand, exchanges, wallets, and the
 *      words scams use: support, official, recovery …), after the same folding.
 *
 * Look-alike folding (`foldLookAlikes`): lower case, hyphens and dots dropped, then digits and
 * letter pairs that read like letters mapped to one letter: 0→o, 1/i/l→l, 3→e, 4→a, 5→s, 7→t, 8→b,
 * 9→g, rn→m, vv→w. Over-matching only refuses a free name; the person picks another.
 */

export type NameRefusal =
  | "too-short"
  | "too-long"
  /** A segment does not start with a letter. */
  | "bad-start"
  /** A segment does not end with a letter or digit. */
  | "bad-end"
  /** A character other than a–z, 0–9, hyphen. */
  | "bad-characters"
  | "has-dot"
  | "double-hyphen"
  /** One of the reserved names or a look-alike of one. */
  | "reserved";

/** Accounts people must not be able to imitate: ours, Hive's own and its best-known apps, and system accounts. */
export const RESERVED_NAMES: readonly string[] = [
  "hivebr",
  "hivebrapp",
  "mengao",
  "hive",
  "hiveio",
  "hive-io",
  "hivefund",
  "hive-fund",
  "peakd",
  "ecency",
  "hiveblog",
  "inleo",
  "leofinance",
  "threespeak",
  "splinterlands",
  "hivebuzz",
  "hivewatchers",
  "spaminator",
  "actifit",
  "liketu",
  "skatehive",
  "peakmonsters",
  "tribaldex",
  "hive-engine",
  "hiveengine",
  "hiveonboard",
  "steem",
  "steemit",
  "null",
  "temp",
  "initminer",
  "miners",
];

/** Text that may not appear anywhere in a new name (after folding): brands, exchanges, wallets, scam words. */
export const IMPERSONATION_STEMS: readonly string[] = [
  "hivebr",
  "binance",
  "upbit",
  "bittrex",
  "huobi",
  "htx",
  "probit",
  "gateio",
  "mexc",
  "bithumb",
  "kucoin",
  "coinbase",
  "kraken",
  "ionomy",
  "blocktrades",
  "deepcrypto",
  "keychain",
  "hivesigner",
  "hiveauth",
  "peakvault",
  "support",
  "official",
  "admin",
  "moderator",
  "recovery",
  "airdrop",
  "giveaway",
];

const SUBSTITUTIONS: readonly [RegExp, string][] = [
  [/rn/g, "m"],
  [/vv/g, "w"],
  [/0/g, "o"],
  [/[1il]/g, "l"],
  [/3/g, "e"],
  [/4/g, "a"],
  [/5/g, "s"],
  [/7/g, "t"],
  [/8/g, "b"],
  [/9/g, "g"],
];

/** A name in the form where look-alikes compare equal (see the module comment). */
export function foldLookAlikes(name: string): string {
  return SUBSTITUTIONS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), plainForm(name));
}

/** Lower case, hyphens and dots dropped: compared too, because folding can merge across a removed hyphen ("br-n" → "m"). */
const plainForm = (name: string) => name.toLowerCase().replace(/[-.]/g, "");

const RESERVED_FORMS = new Set(RESERVED_NAMES.flatMap((name) => [plainForm(name), foldLookAlikes(name)]));
const STEM_FORMS = [...new Set(IMPERSONATION_STEMS.flatMap((stem) => [plainForm(stem), foldLookAlikes(stem)]))];

/** Why `name` breaks the chain's rule, or null when the chain accepts it. */
function chainRefusal(name: string): NameRefusal | null {
  if (name.length < ACCOUNT_NAME_MIN_LENGTH) return "too-short";
  if (name.length > ACCOUNT_NAME_MAX_LENGTH) return "too-long";
  if (isAccountName(name)) return null;
  for (const segment of name.split(".")) {
    if (!/^[a-z0-9-]*$/.test(segment)) return "bad-characters";
    if (segment.length < ACCOUNT_NAME_MIN_LENGTH) return "too-short";
    if (!/^[a-z]/.test(segment)) return "bad-start";
    if (!/[a-z0-9]$/.test(segment)) return "bad-end";
  }
  return "bad-characters";
}

/** Whether `name` is reserved, or a look-alike of a reserved name, or contains an impersonation stem. */
export function isReservedName(name: string): boolean {
  const forms = [plainForm(name), foldLookAlikes(name)];
  return forms.some((form) => RESERVED_FORMS.has(form) || STEM_FORMS.some((stem) => form.includes(stem)));
}

export type NameCheck = { ok: true; name: string } | { ok: false; reason: NameRefusal };

/** THE check of a name typed for a new account: the chain's rule, then our policy. `input` may have "@" and capitals. */
export function checkNewAccountName(input: string): NameCheck {
  const name = input.trim().replace(/^@/, "").toLowerCase();
  if (/[^a-z0-9.-]/.test(name)) return { ok: false, reason: "bad-characters" };
  const chain = chainRefusal(name);
  if (chain) return { ok: false, reason: chain };
  if (name.includes(".")) return { ok: false, reason: "has-dot" };
  if (name.includes("--")) return { ok: false, reason: "double-hyphen" };
  if (isReservedName(name)) return { ok: false, reason: "reserved" };
  return { ok: true, name };
}

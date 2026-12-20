const formatters = new Map<string, Intl.NumberFormat>();

/**
 * A count for display in tight places (likes, replies): exact below 1,000, compact above
 * ("1.2K", "12K", "3.4M"). Negative or non-finite input shows as 0.
 */
export function formatCount(value: number, locale: string): string {
  const safe = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  let formatter = formatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
    formatters.set(locale, formatter);
  }
  return formatter.format(safe);
}

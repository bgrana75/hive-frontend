import { useFormatter } from "next-intl";

const DATE = { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" } as const;
const DATE_TIME = { ...DATE, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" } as const;

/**
 * Dates on the wallet (next power-down payment, savings completion, delegation start): absolute,
 * in UTC with the zone written out ("Dec 25, 2026, 01:23 UTC"), so the server render and the
 * browser agree and the time is unambiguous for money. Works in Server and Client Components.
 */
export function useWalletDate(): (iso: string, withTime?: boolean) => string {
  const format = useFormatter();
  return (iso, withTime = true) => format.dateTime(new Date(iso), withTime ? DATE_TIME : DATE);
}

/**
 * A small count on an icon (the unread notifications on the Alerts entries): a pill in the primary
 * colours, "99+" past `max`. The number is hidden from assistive tech; `label` ("3 unread
 * notifications") is read instead. The caller places it (it is positioned by its wrapper).
 */
export function CountBadge({ count, label, max = 99 }: { count: number; label: string; max?: number }) {
  if (count <= 0) return null;
  return (
    <span data-slot="count-badge" className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 ring-2 ring-card text-[11px] leading-none font-bold text-primary-foreground tabular-nums">
      <span aria-hidden>{count >= max ? `${max}+` : count}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

import { cn } from "cn";

export type ProgressProps = {
  /** Done so far, 0–1; null for "working, amount unknown" (a slow pulse). */
  value: number | null;
  /** Accessible name ("Uploading video"). */
  label: string;
  /** Stalled or failed: the bar turns muted (the text beside it says why). */
  tone?: "active" | "muted";
  className?: string;
};

/** A thin determinate progress bar (`role="progressbar"`), full width of its container. */
export function Progress({ value, label, tone = "active", className }: ProgressProps) {
  const percent = value === null ? null : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      data-slot="progress"
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-300",
          tone === "active" ? "bg-primary" : "bg-muted-foreground/40",
          percent === null && "w-1/3 animate-pulse",
        )}
        style={percent === null ? undefined : { width: `${percent}%` }}
      />
    </div>
  );
}

/** Meter fills: the two resource bars and their low state. */
const METER_TONE = {
  voting: "bg-mana-voting",
  rc: "bg-mana-rc",
  low: "bg-destructive",
} as const;

/** Meter heights: `hair` 3px (under the header's avatar), `sm` 6px (as Progress). */
const METER_SIZE = {
  hair: "h-[3px]",
  sm: "h-1.5",
} as const;

export type MeterProps = {
  /** How full, 0–1. */
  value: number;
  /** Accessible name ("Voting power"); leave out with `decorative`. */
  label?: string;
  tone: keyof typeof METER_TONE;
  size?: keyof typeof METER_SIZE;
  /** A visual copy of values given in text nearby: hidden from screen readers. */
  decorative?: boolean;
  className?: string;
};

/** A thin level gauge (`role="meter"`): how full something is, not how far a task has come (Progress). Full width of its container. */
export function Meter({ value, label, tone, size = "sm", decorative = false, className }: MeterProps) {
  const percent = Math.min(100, Math.max(0, value * 100));
  return (
    <div
      role={decorative ? undefined : "meter"}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : label}
      aria-valuemin={decorative ? undefined : 0}
      aria-valuemax={decorative ? undefined : 100}
      aria-valuenow={decorative ? undefined : Math.round(percent * 100) / 100}
      data-slot="meter"
      data-tone={tone}
      className={cn("w-full overflow-hidden rounded-full bg-muted-foreground/25", METER_SIZE[size], className)}
    >
      <div className={cn("h-full rounded-full", METER_TONE[tone])} style={{ width: `${percent}%` }} />
    </div>
  );
}

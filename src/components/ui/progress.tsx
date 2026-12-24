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

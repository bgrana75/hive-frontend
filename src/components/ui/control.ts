/**
 * Shared measurements for every control, so Button, Input, Select, Search box and Tabs agree on
 * height, type size, border and focus style (CLAUDE.md §5). Change a control dimension here.
 *
 * md = 40px: default and the action row (touch target ≥ 40px). sm = 36px: comments, dense rows.
 * quiet = 32px: the snaps' quiet action row (plain icons, X-like); on phones each target reaches
 * 44px tall through `TOUCH_TARGET`, without making the row taller.
 * `narrow`: full height, 6px (md) or 4px (sm) narrower than the square: an icon beside a count in
 * one pill (the vote arrows), so the pill with its divider still fits the narrow rows.
 * `dot`: the round box inside a `narrow` button, as wide as the button (the voted arrow's filled
 * circle), so it stays round and keeps its distance from the count.
 */
export const CONTROL_SIZE = {
  md: { height: "h-10", text: "text-sm", square: "size-10", narrow: "h-10 w-[34px]", dot: "size-[34px]" },
  sm: { height: "h-9", text: "text-[13px]", square: "size-9", narrow: "h-9 w-8", dot: "size-8" },
  quiet: { height: "h-8", text: "text-[13px]", square: "size-8", dot: "size-8" },
} as const;

/**
 * An invisible hit area 6px above and below a 32px control on phones (44px in all), for the quiet
 * action row. The row keeps its 32px height; neighbours side by side do not overlap.
 */
export const TOUCH_TARGET = "relative max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-1.5 max-sm:after:content-['']";

/** An invisible hit area 4px around a 36px round control (44px in all): buttons over a picture. */
export const OVERLAY_TOUCH_TARGET = "relative after:absolute after:-inset-1 after:rounded-full after:content-['']";

/** The sizes of general controls (tabs, fields); `quiet` is the snaps' action row only. */
export type ControlSize = Exclude<keyof typeof CONTROL_SIZE, "quiet">;

/**
 * The surface of a text-entry control. 16px text on phones (iOS zooms into smaller inputs on
 * focus), 14px from md up, like the rest of the controls.
 */
export const FIELD_SURFACE = [
  "focus-ring w-full min-w-0 border border-input bg-background text-base text-foreground transition-colors md:text-sm",
  "placeholder:text-muted-foreground",
  "aria-invalid:border-destructive",
  "disabled:cursor-not-allowed disabled:opacity-50",
].join(" ");

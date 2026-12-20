/**
 * Shared measurements for every control, so Button, Input, Select, Search box and Tabs agree on
 * height, type size, border and focus style (CLAUDE.md §5). Change a control dimension here.
 *
 * md = 40px: default and the action row (touch target ≥ 40px). sm = 36px: comments, dense rows.
 */
export const CONTROL_SIZE = {
  md: { height: "h-10", text: "text-sm", square: "size-10" },
  sm: { height: "h-9", text: "text-[13px]", square: "size-9" },
} as const;

export type ControlSize = keyof typeof CONTROL_SIZE;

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

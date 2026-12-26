/**
 * Shared look of everything that floats: select lists, dropdown menus, dialogs, toasts.
 * One border, one radius, one surface, one soft lift (`shadow-popup`, a token per theme).
 */
export const POPUP_SURFACE =
  "rounded-lg border border-border bg-popover p-1 shadow-popup text-sm text-popover-foreground outline-none origin-(--transform-origin) transition-[opacity,transform] duration-100 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0";

/** A row inside a select list or menu. Highlighted by keyboard or pointer. */
export const MENU_ITEM =
  "relative flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:size-4";

"use client";

import { useThemeSync } from "./use-theme";

/** Mounted once in the root layout. Renders nothing. */
export function ThemeSync() {
  useThemeSync();
  return null;
}

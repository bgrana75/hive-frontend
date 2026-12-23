"use client";

import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";

import { THEME_BAR_COLOUR } from "@/config/theme-colours";

import { applyThemeColorMeta, DEFAULT_THEME, isTheme, readStoredTheme, THEME_ATTRIBUTE, THEME_STORAGE_KEY, type Theme } from "./theme";

const CHANGE_EVENT = "themechange";

function currentTheme(): Theme {
  const value = document.documentElement.getAttribute(THEME_ATTRIBUTE);
  return isTheme(value) ? value : DEFAULT_THEME;
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute(THEME_ATTRIBUTE, theme);
  applyThemeColorMeta(theme, THEME_BAR_COLOUR);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) applyTheme(readStoredTheme());
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * The active theme and a setter that applies and remembers a choice. `theme` is `null` during
 * server rendering and hydration, because the server cannot know the stored choice.
 */
export function useTheme(): { theme: Theme | null; setTheme: (theme: Theme) => void } {
  const theme = useSyncExternalStore<Theme | null>(subscribe, currentTheme, () => null);

  const setTheme = useCallback((next: Theme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the choice then lasts for this page only.
    }
    applyTheme(next);
  }, []);

  return { theme, setTheme };
}

/**
 * Re-applies the stored theme after hydration. A no-op in production; in development React's
 * Strict Mode remount resets the <html> attributes the head script set.
 */
export function useThemeSync() {
  useLayoutEffect(() => {
    const stored = readStoredTheme();
    if (currentTheme() !== stored || !document.documentElement.hasAttribute(THEME_ATTRIBUTE)) applyTheme(stored);
  }, []);
}

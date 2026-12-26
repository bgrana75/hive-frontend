"use client";

import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";

import { crossFade } from "@/lib/motion";

import { DEFAULT_POST_VIEW, POST_VIEW_ATTRIBUTE, POST_VIEW_STORAGE_KEY, postViewOf, type PostView } from "./post-view";

const CHANGE_EVENT = "postviewchange";

function readStored(): PostView {
  try {
    return postViewOf(window.localStorage.getItem(POST_VIEW_STORAGE_KEY));
  } catch {
    return DEFAULT_POST_VIEW;
  }
}

/** The view <html> is laid out in (the head script set it on load). */
function currentView(): PostView {
  return postViewOf(document.documentElement.getAttribute(POST_VIEW_ATTRIBUTE));
}

function applyView(view: PostView) {
  if (view === DEFAULT_POST_VIEW) document.documentElement.removeAttribute(POST_VIEW_ATTRIBUTE);
  else document.documentElement.setAttribute(POST_VIEW_ATTRIBUTE, view);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  // Another tab changed it: follow, as the theme does.
  const onStorage = (event: StorageEvent) => {
    if (event.key === POST_VIEW_STORAGE_KEY) applyView(readStored());
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * The posts feed's view and a setter that applies and remembers a choice (this device). `view` is
 * null during server rendering and hydration: the server cannot know the stored choice (the layout
 * itself is right from the first paint: the head script and the `compact:` variant).
 */
export function usePostView(): { view: PostView | null; setView: (view: PostView) => void } {
  const view = useSyncExternalStore<PostView | null>(subscribe, currentView, () => null);
  const setView = useCallback((next: PostView) => {
    try {
      window.localStorage.setItem(POST_VIEW_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (private mode): the choice lasts for this page only.
    }
    // The feed fades from one view to the other instead of jumping.
    crossFade(() => applyView(next));
  }, []);
  return { view, setView };
}

/**
 * Re-applies the stored view after hydration: a no-op in production; in development React's Strict
 * Mode remount can reset the <html> attributes the head script set (as `useThemeSync`).
 */
export function usePostViewSync() {
  useLayoutEffect(() => {
    const stored = readStored();
    if (currentView() !== stored) applyView(stored);
  }, []);
}

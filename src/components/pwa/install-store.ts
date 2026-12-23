"use client";

import { useSyncExternalStore } from "react";

import { PHONE_QUERY } from "@/components/ui/use-media-query";

import {
  INSTALL_PROMPT_EVENT,
  INSTALL_PROMPT_GLOBAL,
  INSTALL_STORAGE,
  installOfferOf,
  isIosDevice,
  isMobileDevice,
  nextVisitCount,
  showInstallBanner,
  type InstallOffer,
} from "./install-state";

/** The browser's install prompt (Chromium's `BeforeInstallPromptEvent`, not in the DOM typings). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface InstallState {
  /** What the Settings entry offers. */
  offer: InstallOffer;
  /** Whether the one-time phone banner shows. */
  banner: boolean;
  /** Running as the installed app. */
  standalone: boolean;
}

const SERVER_STATE: InstallState = { offer: "none", banner: false, standalone: false };
const STANDALONE_QUERY = "(display-mode: standalone)";

let prompt: InstallPromptEvent | null = null;
let state: InstallState = SERVER_STATE;
let started = false;
const listeners = new Set<() => void>();

function storage(kind: "local" | "session"): Storage | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Running as the installed app: display-mode standalone, or iOS home screen apps' own flag. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios || (typeof window.matchMedia === "function" && window.matchMedia(STANDALONE_QUERY).matches);
}

/** Counts this visit once per browser session; returns the visits so far. */
function countVisit(): number {
  const local = storage("local");
  const session = storage("session");
  const counted = session?.getItem(INSTALL_STORAGE.visitCounted) === "1";
  const visits = nextVisitCount(local?.getItem(INSTALL_STORAGE.visits) ?? null, counted);
  try {
    local?.setItem(INSTALL_STORAGE.visits, String(visits));
    session?.setItem(INSTALL_STORAGE.visitCounted, "1");
  } catch {
    // Storage full or blocked: the banner then waits; the Settings entry still works.
  }
  return visits;
}

let visits = 0;

function recompute() {
  const ios = isIosDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  const facts = {
    standalone: isStandalone(),
    canPrompt: prompt !== null,
    ios,
    walletBrowser: isMobileDevice(navigator.userAgent, ios) && "hive_keychain" in window,
    phone: typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches,
    dismissed: storage("local")?.getItem(INSTALL_STORAGE.dismissed) === "1",
    visits,
  };
  const next: InstallState = { offer: installOfferOf(facts), banner: showInstallBanner(facts), standalone: facts.standalone };
  if (next.offer !== state.offer || next.banner !== state.banner || next.standalone !== state.standalone) {
    state = next;
    for (const listener of listeners) listener();
  }
}

function adoptPrompt() {
  const early = (window as unknown as Record<string, InstallPromptEvent | undefined>)[INSTALL_PROMPT_GLOBAL];
  if (early) prompt = early;
  recompute();
}

/** Starts listening once, on the first subscriber: the head script's captured prompt, installs, display mode, screen size. */
function start() {
  if (started) return;
  started = true;
  visits = countVisit();
  window.addEventListener(INSTALL_PROMPT_EVENT, adoptPrompt);
  window.addEventListener("appinstalled", () => {
    prompt = null;
    recompute();
  });
  window.matchMedia?.(STANDALONE_QUERY).addEventListener("change", recompute);
  window.matchMedia?.(PHONE_QUERY).addEventListener("change", recompute);
  adoptPrompt();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => listeners.delete(listener);
}

/** The install entry's state, following the browser. Nothing is offered on the server or while hydrating. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER_STATE,
  );
}

/** Opens the browser's install prompt (offer "prompt"). The prompt can be used once; after it the offer is recomputed. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = prompt;
  if (!event) return "unavailable";
  prompt = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  recompute();
  return outcome;
}

/** Hides the phone banner for good on this device (the Settings entry stays). */
export function dismissInstallBanner() {
  try {
    storage("local")?.setItem(INSTALL_STORAGE.dismissed, "1");
  } catch {
    // Blocked storage: hidden for this page only.
  }
  recompute();
  if (state.banner) {
    state = { ...state, banner: false };
    for (const listener of listeners) listener();
  }
}

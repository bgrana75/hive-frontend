"use client";

import { useEffect } from "react";

import { CACHE_PREFIX, SERVICE_WORKER_URL, type LocaleMessage } from "@/lib/pwa/service-worker";

/** How often an open app asks for a new worker when it comes back to the foreground. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Registers the service worker (docs/PWA.md §3), or removes it. Mounted once in the document.
 *
 * `enabled` is decided on the server when the page is built: production, with the kill switch
 * `SERVICE_WORKER_ENABLED` on. Enabled: register `/sw.js` (never from the HTTP cache), tell the worker
 * which language this page is in (its offline page follows it), and check for a new worker when the
 * app returns to the foreground at most once an hour (a home screen app can stay open for days).
 * Disabled: unregister any worker this origin still has and delete our caches, so a recalled worker
 * also goes away on pages built with the switch off (development included).
 */
export function ServiceWorkerRegistrar({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (!enabled) {
      void navigator.serviceWorker.getRegistrations().then((registrations) => registrations.forEach((registration) => void registration.unregister()));
      if ("caches" in window) void caches.keys().then((keys) => keys.filter((key) => key.startsWith(CACHE_PREFIX)).forEach((key) => void caches.delete(key)));
      return;
    }
    let lastCheck = Date.now();
    let registration: ServiceWorkerRegistration | null = null;
    navigator.serviceWorker
      .register(SERVICE_WORKER_URL, { scope: "/", updateViaCache: "none" })
      .then((registered) => {
        registration = registered;
        return navigator.serviceWorker.ready;
      })
      .then((ready) => {
        const message: LocaleMessage = { type: "locale", locale: document.documentElement.lang };
        ready.active?.postMessage(message);
      })
      .catch(() => undefined);
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !registration || Date.now() - lastCheck < UPDATE_CHECK_MS) return;
      lastCheck = Date.now();
      registration.update().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [enabled]);
  return null;
}

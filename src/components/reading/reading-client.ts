"use client";

import { useEffect } from "react";

import { useSession } from "@/components/auth/session-provider";
import type { ReadingEvent } from "@/domain/reading/reading";

import { createReadingQueue, type ReadingQueue, type ReadingSendOutcome } from "./reading-queue";

/**
 * The tab's one reading queue, wired to the real endpoint and to the page lifecycle: what is
 * waiting is sent with `sendBeacon` when the tab is hidden or closed. Created on first use in the
 * browser, never on the server, so public pages stay static: nothing here runs during rendering.
 */

const ENDPOINT = "/api/reading/events";

async function sendReadingEvents(events: ReadingEvent[], beacon: boolean): Promise<ReadingSendOutcome> {
  const body = JSON.stringify({ events });
  // text/plain: a beacon may send it without a preflight; the server parses the JSON itself.
  if (beacon && typeof navigator.sendBeacon === "function") {
    return navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "text/plain;charset=UTF-8" })) ? "stored" : "failed";
  }
  const response = await fetch(ENDPOINT, {
    method: "POST",
    body,
    keepalive: true,
    credentials: "same-origin",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
  });
  if (!response.ok) return "failed";
  const answer: unknown = await response.json().catch(() => null);
  return typeof answer === "object" && answer !== null && "status" in answer && answer.status === "off" ? "off" : "stored";
}

let queue: ReadingQueue | null = null;

/** The tab's queue (browser only). */
export function readingQueue(): ReadingQueue {
  if (queue) return queue;
  const created = createReadingQueue({ send: sendReadingEvents });
  const hide = () => created.flush(true);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hide();
  });
  window.addEventListener("pagehide", hide);
  queue = created;
  return created;
}

/** Keeps the queue on the session's account; returns that account (null when logged out, undefined while unknown). */
export function useReadingAccount(): string | null | undefined {
  const session = useSession();
  const account = session === undefined ? undefined : (session?.account ?? null);
  useEffect(() => {
    if (account !== undefined) readingQueue().setAccount(account);
  }, [account]);
  return account;
}

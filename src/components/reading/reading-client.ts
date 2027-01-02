"use client";

import { useEffect } from "react";

import { useSession } from "@/components/auth/session-provider";
import { JUST_SHOWN, justShownValue, parseJustShown, withJustShown, type ReadingEvent } from "@/domain/reading/reading";

import { createReadingQueue, type ReadingQueue, type ReadingSendOutcome } from "./reading-queue";

/**
 * The tab's one reading queue, wired to the real endpoint and to the page lifecycle: what is
 * waiting is sent with `sendBeacon` when the tab is hidden or closed. Created on first use in the
 * browser, never on the server, so public pages stay static: nothing here runs during rendering.
 * It also keeps the browser's just-shown note (`JUST_SHOWN`): a beacon sent as the page unloads
 * can still be on its way when a reload asks For you for its first page, so the ids of the last
 * cards shown ride on the reload itself, in a cookie that expires by itself within minutes.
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

/** Writes (or, with no ids, deletes) the just-shown cookie. */
function writeJustShown(ids: readonly number[]) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const maxAge = ids.length > 0 ? JUST_SHOWN.maxAgeSeconds : 0;
  document.cookie = `${JUST_SHOWN.cookie}=${justShownValue(ids)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}

function readJustShown(): number[] {
  const prefix = `${JUST_SHOWN.cookie}=`;
  const found = document.cookie.split("; ").find((part) => part.startsWith(prefix));
  return parseJustShown(found?.slice(prefix.length));
}

/**
 * Notes that the card of mirror post `id` was just reported as shown (only while events are
 * collected: logged in, personalisation on). Browser only.
 */
export function noteJustShown(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0 || !readingQueue().active()) return;
  writeJustShown(withJustShown(readJustShown(), id));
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
    if (account === undefined) return;
    readingQueue().setAccount(account);
    // Logged out: the note of what this browser showed goes too.
    if (account === null && readJustShown().length > 0) writeJustShown([]);
  }, [account]);
  return account;
}

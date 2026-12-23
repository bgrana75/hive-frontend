import { READING } from "@/domain/interest-profile/interest-profile";
import { MAX_READING_EVENTS, READING_BATCH, type ReadingEvent } from "@/domain/reading/reading";

/**
 * The browser side of reading signals (src/domain/reading/reading.ts): ONE queue per tab that
 * batches impressions, opens and reading time into one request to `/api/reading/events`. Only
 * while a Hive session is known (`setAccount`); logged out nothing is queued or sent. When the
 * server answers `off` (personalisation turned off in Settings) the queue stops for that account.
 * The real transport and the page-hide wiring are in `reading-client.ts`; this part is pure enough
 * to test without a browser.
 */

/** What a send answered: stored, personalisation off, or failed (the batch is dropped: signals are best-effort). */
export type ReadingSendOutcome = "stored" | "off" | "failed";

export interface ReadingQueueDeps {
  /** Sends one batch. `beacon`: the page is going away, use a transport that survives it. */
  send: (events: ReadingEvent[], beacon: boolean) => Promise<ReadingSendOutcome>;
  schedule?: (run: () => void, ms: number) => unknown;
}

export interface ReadingQueue {
  /** The logged-in account, or null: logged out, everything waiting is dropped and nothing is queued. */
  setAccount(account: string | null): void;
  push(event: ReadingEvent): void;
  /** Sends what is waiting now (`beacon` when the page is being hidden or closed). */
  flush(beacon?: boolean): void;
  /** Whether events are collected now (an account is set and the server did not say off). */
  active(): boolean;
}

export function createReadingQueue({ send, schedule = setTimeout }: ReadingQueueDeps): ReadingQueue {
  let account: string | null = null;
  let off = false;
  let waiting: ReadingEvent[] = [];
  let timer = false;

  const flush = (beacon = false) => {
    timer = false;
    if (waiting.length === 0 || account === null || off) {
      waiting = [];
      return;
    }
    const forAccount = account;
    while (waiting.length > 0) {
      const batch = waiting.slice(0, MAX_READING_EVENTS);
      waiting = waiting.slice(MAX_READING_EVENTS);
      void send(batch, beacon)
        .catch((): ReadingSendOutcome => "failed")
        .then((outcome) => {
          if (outcome === "off" && account === forAccount) {
            off = true;
            waiting = [];
          }
        });
    }
  };

  return {
    setAccount(next) {
      if (next === account) return;
      account = next;
      off = false;
      waiting = [];
    },
    push(event) {
      if (account === null || off) return;
      if (event.kind === "dwell" && (event.ms <= 0 || event.ms > READING.maxDwellMs)) return;
      waiting.push(event);
      if (waiting.length >= READING_BATCH.maxEvents) flush();
      else if (!timer) {
        timer = true;
        schedule(() => flush(), READING_BATCH.delayMs);
      }
    },
    flush,
    active: () => account !== null && !off,
  };
}

/**
 * Focused reading time on one page: runs only while every condition holds (tab visible, window
 * focused, the post on screen), and never adds up past READING.maxDwellMs. `take()` returns the
 * time since the last take (for one dwell report) and keeps counting.
 */
export function createDwellClock(now: () => number = () => performance.now()) {
  let runningSince: number | null = null;
  let banked = 0;
  let reported = 0;
  const conditions = { visible: false, focused: false, onScreen: false };

  const total = () => banked + (runningSince === null ? 0 : now() - runningSince);
  const update = () => {
    const shouldRun = conditions.visible && conditions.focused && conditions.onScreen;
    if (shouldRun && runningSince === null) runningSince = now();
    if (!shouldRun && runningSince !== null) {
      banked += now() - runningSince;
      runningSince = null;
    }
  };

  return {
    set(condition: keyof typeof conditions, value: boolean) {
      conditions[condition] = value;
      update();
    },
    /** Milliseconds read since the last take, within the cap (whole milliseconds, 0 when none). */
    take(): number {
      const capped = Math.min(READING.maxDwellMs, total());
      const delta = Math.floor(capped - reported);
      reported += Math.max(0, delta);
      return Math.max(0, delta);
    },
  };
}

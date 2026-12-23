import { describe, expect, it, vi } from "vitest";

import { READING } from "@/domain/interest-profile/interest-profile";
import { READING_BATCH, type ReadingEvent } from "@/domain/reading/reading";

import { createDwellClock, createReadingQueue, type ReadingSendOutcome } from "./reading-queue";

const event = (permlink: string): ReadingEvent => ({ kind: "impression", author: "alice", permlink });

function setup(outcome: ReadingSendOutcome = "stored") {
  const timers: (() => void)[] = [];
  const send = vi.fn<(events: ReadingEvent[], beacon: boolean) => Promise<ReadingSendOutcome>>(async () => outcome);
  const queue = createReadingQueue({ send, schedule: (run) => timers.push(run) });
  return { queue, send, runTimers: () => timers.splice(0).forEach((run) => run()) };
}

describe("the reading queue", () => {
  it("collects nothing while logged out", () => {
    const { queue, send, runTimers } = setup();
    queue.push(event("a"));
    runTimers();
    queue.flush(true);
    expect(send).not.toHaveBeenCalled();
    expect(queue.active()).toBe(false);
  });

  it("sends what arrived within the delay in one batch", () => {
    const { queue, send, runTimers } = setup();
    queue.setAccount("me");
    queue.push(event("a"));
    queue.push(event("b"));
    expect(send).not.toHaveBeenCalled();
    runTimers();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith([event("a"), event("b")], false);
  });

  it("sends at once when the batch is full, and with a beacon when the page hides", () => {
    const { queue, send } = setup();
    queue.setAccount("me");
    for (let index = 0; index < READING_BATCH.maxEvents; index += 1) queue.push(event(`p${index}`));
    expect(send).toHaveBeenCalledTimes(1);
    queue.push(event("last"));
    queue.flush(true);
    expect(send).toHaveBeenLastCalledWith([event("last")], true);
  });

  it("stops for the account when the server says personalisation is off, and starts again for another", async () => {
    const { queue, send } = setup("off");
    queue.setAccount("me");
    queue.push(event("a"));
    queue.flush();
    await vi.waitFor(() => expect(queue.active()).toBe(false));
    queue.push(event("b"));
    queue.flush();
    expect(send).toHaveBeenCalledTimes(1);
    queue.setAccount("other");
    expect(queue.active()).toBe(true);
  });

  it("drops what was waiting when the user logs out", () => {
    const { queue, send, runTimers } = setup();
    queue.setAccount("me");
    queue.push(event("a"));
    queue.setAccount(null);
    runTimers();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("the dwell clock", () => {
  it("counts only while visible, focused and on screen, and reports increments", () => {
    let now = 0;
    const clock = createDwellClock(() => now);
    clock.set("visible", true);
    clock.set("focused", true);
    now = 5_000;
    expect(clock.take()).toBe(0);
    clock.set("onScreen", true);
    now = 12_000;
    clock.set("focused", false);
    now = 50_000;
    expect(clock.take()).toBe(7_000);
    clock.set("focused", true);
    now = 53_000;
    expect(clock.take()).toBe(3_000);
    expect(clock.take()).toBe(0);
  });

  it("never reports more than the cap in total", () => {
    let now = 0;
    const clock = createDwellClock(() => now);
    clock.set("visible", true);
    clock.set("focused", true);
    clock.set("onScreen", true);
    now = READING.maxDwellMs * 3;
    expect(clock.take()).toBe(READING.maxDwellMs);
    now += 60_000;
    expect(clock.take()).toBe(0);
  });
});

import { describe, expect, it, vi } from "vitest";

import { createRecentShare } from "./recent-share";

describe("createRecentShare", () => {
  it("runs a read once for callers within the window, and again after it", async () => {
    let time = 0;
    const share = createRecentShare({ ttlMs: 1_000, now: () => time });
    const run = vi.fn(async () => "row");
    expect(await Promise.all([share("a", run), share("a", run)])).toEqual(["row", "row"]);
    time = 900;
    await share("a", run);
    expect(run).toHaveBeenCalledTimes(1);
    time = 1_001;
    await share("a", run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps keys apart", async () => {
    const share = createRecentShare({ ttlMs: 1_000 });
    expect(await share("a", async () => 1)).toBe(1);
    expect(await share("b", async () => 2)).toBe(2);
  });

  it("forgets a failed read, so the next caller runs it again", async () => {
    const share = createRecentShare({ ttlMs: 1_000 });
    await expect(share("a", async () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    await Promise.resolve();
    expect(await share("a", async () => "row")).toBe("row");
  });

  it("holds at most max keys, dropping the oldest", async () => {
    const share = createRecentShare({ ttlMs: 1_000, max: 1 });
    const run = vi.fn(async () => "a");
    await share("a", run);
    await share("b", async () => "b");
    await share("a", run);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

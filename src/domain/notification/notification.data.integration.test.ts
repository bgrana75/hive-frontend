import { describe, expect, it, vi } from "vitest";

import { NOTIFICATION_DEFAULTS } from "./notification";

/**
 * Live, read-only: the notification reads against the public HafSQL node and our like index for
 * public accounts (replies, mentions, follows, votes, transfers and delegations are public chain
 * data). No session, no notification_state row: the state is passed in. Light: one page per case.
 */

vi.mock("next/cache", () => ({ cacheLife: () => undefined, cacheTag: () => undefined, revalidateTag: () => undefined }));

const { readNotificationPage } = await import("./notification.data");
const state = { lastReadAt: null, settings: { ...NOTIFICATION_DEFAULTS, vote: true } };

describe("notifications, live", () => {
  it.each(["acidyo", "ecency"])("reads a page of every kind for @%s, mapped and grouped", async (account) => {
    const started = Date.now();
    const page = await readNotificationPage(account, "all", null, state);
    const ms = Date.now() - started;
    console.info(`@${account}: ${page.items.length} rows in ${ms} ms, kinds ${[...new Set(page.items.map(({ kind }) => kind))].join(", ")}, unavailable [${page.unavailable.join(", ")}]`);
    expect(page.unavailable).toEqual([]);
    expect(page.items.length).toBeGreaterThan(0);
    for (const item of page.items) {
      expect(item.url.startsWith("/@")).toBe(true);
      expect(item.actors.length).toBeGreaterThan(0);
    }
    if (page.nextCursor) {
      const next = await readNotificationPage(account, "all", page.nextCursor, state);
      expect(next.items.every(({ createdAt }) => createdAt < (page.nextCursor as string))).toBe(true);
    }
  });

  it("reads the wallet tab and the votes tab on their own", async () => {
    const wallet = await readNotificationPage("ecency", "wallet", null, state);
    expect(wallet.items.every(({ kind }) => kind === "transfer" || kind === "delegation")).toBe(true);
    const votes = await readNotificationPage("acidyo", "votes", null, state);
    expect(votes.items.every(({ kind, amount }) => kind === "vote" && amount?.kind === "payout")).toBe(true);
  });
});

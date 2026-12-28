import { describe, expect, it } from "vitest";

import { toUserRef } from "@/domain/user/user";

import {
  contentExcerpt,
  contentRefKind,
  formatNotificationAmount,
  groupNotifications,
  isUnread,
  keepEvent,
  kindsOf,
  notificationMemo,
  mergePage,
  NOTIFICATION_DEFAULTS,
  parseNotificationCursor,
  parseNotificationFilter,
  readMarker,
  settingsOf,
  autoReadUpTo,
  offersMarkAllRead,
  unreadCount,
  UNREAD_COUNT_CAP,
  votePayloadMilliHbd,
  type NotificationEvent,
  type SourceRead,
} from "./notification";

const deps = {
  toUserRef,
  url: { content: (author: string, permlink: string) => `/@${author}/${permlink}`, user: (name: string) => `/@${name}`, wallet: (kind: string) => `/@me/wallet?history=${kind}s` },
};

const post = { author: "me", permlink: "p1", kind: "post" as const, excerpt: "My post" };
const event = (id: string, kind: NotificationEvent["kind"], actor: string, createdAt: string, extra: Partial<NotificationEvent> = {}): NotificationEvent => ({
  id,
  kind,
  actor,
  createdAt,
  target: null,
  source: null,
  ...extra,
});
const t = (minute: number) => new Date(Date.UTC(2026, 11, 20, 12, minute)).toISOString();

describe("settings and filters", () => {
  it("fills stored settings over the defaults, ignoring unknown keys and wrong types", () => {
    expect(settingsOf(null)).toEqual(NOTIFICATION_DEFAULTS);
    expect(settingsOf({ vote: true, like: "no", bogus: true })).toEqual({ ...NOTIFICATION_DEFAULTS, vote: true });
  });

  it("keeps votes out of All by default, but the Votes tab always lists them", () => {
    expect(kindsOf("all", NOTIFICATION_DEFAULTS)).not.toContain("vote");
    expect(kindsOf("all", NOTIFICATION_DEFAULTS)).toEqual(["reply", "mention", "like", "follow", "reblog", "transfer", "delegation"]);
    expect(kindsOf("votes", { ...NOTIFICATION_DEFAULTS, vote: false })).toEqual(["vote"]);
    expect(kindsOf("wallet", { ...NOTIFICATION_DEFAULTS, wallet: false })).toEqual(["transfer", "delegation"]);
    expect(kindsOf("all", { ...NOTIFICATION_DEFAULTS, wallet: false, vote: true })).toEqual(["reply", "mention", "like", "follow", "reblog", "vote"]);
  });

  it("reads the filter from the URL, unknown as All", () => {
    expect(parseNotificationFilter("votes")).toBe("votes");
    expect(parseNotificationFilter("nope")).toBe("all");
    expect(parseNotificationFilter(["votes"])).toBe("all");
  });
});

describe("content and payloads", () => {
  it("tells posts, snaps and comments apart", () => {
    expect(contentRefKind(0, "")).toBe("post");
    expect(contentRefKind(1, "peak.snaps")).toBe("snap");
    expect(contentRefKind(1, "alice")).toBe("comment");
    expect(contentRefKind(2, "peak.snaps")).toBe("comment");
  });

  it("uses a post's title, else a short plain excerpt of the body", () => {
    expect(contentExcerpt("Title", "body")).toBe("Title");
    expect(contentExcerpt("", "**Hello** [link](https://x.y) world")).toBe("Hello link world");
    expect(contentExcerpt(null, null)).toBe("");
  });

  it("reads hivemind's vote payload as milli-HBD", () => {
    expect(votePayloadMilliHbd("($0.19)")).toBe(190);
    expect(votePayloadMilliHbd("($1,234.50)")).toBe(1_234_500);
    expect(votePayloadMilliHbd("")).toBe(0);
    expect(votePayloadMilliHbd(null)).toBe(0);
  });

  it("never shows an encrypted memo, and cuts long ones", () => {
    expect(notificationMemo("#A5m9vuh9yHV4FNjZPvuwJuWUSyy3b7VBT1ttRHwQKC8YC5X2SmSxt2c")).toEqual({ memo: null, memoEncrypted: true });
    expect(notificationMemo("  ")).toEqual({ memo: null, memoEncrypted: false });
    expect(notificationMemo("thanks\n\nfor it")).toEqual({ memo: "thanks for it", memoEncrypted: false });
    expect(notificationMemo("x".repeat(300)).memo).toHaveLength(141);
  });
});

describe("mergePage", () => {
  const read = (events: NotificationEvent[], hasMore = false): SourceRead => ({ events, hasMore, oldest: events.at(-1)?.createdAt ?? null });

  it("merges sources newest first and ends when nothing is left", () => {
    const { events, nextCursor } = mergePage([read([event("a", "reply", "x", t(5)), event("b", "reply", "x", t(1))]), read([event("c", "like", "y", t(3))])], 10);
    expect(events.map(({ id }) => id)).toEqual(["a", "c", "b"]);
    expect(nextCursor).toBeNull();
  });

  it("cuts at the page size and continues before that time", () => {
    const many = Array.from({ length: 5 }, (_, i) => event(`s${i}`, "reply", "x", t(50 - i)));
    const { events, nextCursor } = mergePage([read(many), read([event("l", "like", "y", t(10))])], 3);
    expect(events.map(({ id }) => id)).toEqual(["s0", "s1", "s2"]);
    expect(nextCursor).toBe(t(48));
  });

  it("never skips a source that stopped early: the page ends at its oldest row", () => {
    const social = read([event("s0", "reply", "x", t(50)), event("s1", "reply", "x", t(40))], true);
    const likes = read([event("l0", "like", "y", t(45)), event("l1", "like", "y", t(30)), event("l2", "like", "y", t(20))]);
    const { events, nextCursor } = mergePage([social, likes], 3);
    expect(events.map(({ id }) => id)).toEqual(["s0", "l0", "s1"]);
    expect(nextCursor).toBe(t(40));
  });

  it("uses the oldest row read even when the source filtered it out", () => {
    const social: SourceRead = { events: [event("s0", "reply", "x", t(50))], hasMore: true, oldest: t(30) };
    const { events, nextCursor } = mergePage([social, read([event("l0", "like", "y", t(35)), event("l1", "like", "y", t(10))])], 30);
    expect(events.map(({ id }) => id)).toEqual(["s0", "l0"]);
    expect(nextCursor).toBe(t(30));
  });
});

describe("groupNotifications", () => {
  it("groups likes per target with distinct actors, at the place of the newest", () => {
    const items = groupNotifications(
      [
        event("l1", "like", "bob", t(9), { target: post }),
        event("r1", "reply", "carol", t(8), { target: post, source: { author: "carol", permlink: "re", kind: "comment", excerpt: "Nice!" } }),
        event("l2", "like", "dave", t(7), { target: post }),
        event("l3", "like", "bob", t(6), { target: post }),
        event("l4", "like", "erin", t(5), { target: { ...post, permlink: "p2" } }),
      ],
      deps,
    );
    expect(items.map(({ kind, actorCount }) => [kind, actorCount])).toEqual([
      ["like", 2],
      ["reply", 1],
      ["like", 1],
    ]);
    expect(items[0]).toMatchObject({ createdAt: t(9), url: "/@me/p1", target: { kind: "post", excerpt: "My post" } });
    expect(items[0].actors.map(({ name }) => name)).toEqual(["bob", "dave"]);
    expect(items[1]).toMatchObject({ url: "/@carol/re", excerpt: "Nice!", sourceKind: "comment" });
  });

  it("sums a post's votes and keeps them apart from its likes", () => {
    const items = groupNotifications(
      [
        event("v1", "vote", "a", t(9), { target: post, milliHbd: 190 }),
        event("l1", "like", "b", t(8), { target: post }),
        event("v2", "vote", "c", t(7), { target: post, milliHbd: 60 }),
      ],
      deps,
    );
    expect(items.map(({ kind, amount }) => [kind, amount])).toEqual([
      ["vote", { kind: "payout", milliHbd: 250 }],
      ["like", null],
    ]);
  });

  it("writes a row's value in the reader's locale", () => {
    expect(formatNotificationAmount({ kind: "payout", milliHbd: 250 }, "en")).toBe("$0.25");
    expect(formatNotificationAmount({ kind: "asset", amount: { units: "1000000", symbol: "HP" } }, "en")).toBe("1,000.000 HP");
    expect(formatNotificationAmount({ kind: "asset", amount: { units: "1000000", symbol: "HP" } }, "pt-BR")).toBe("1.000,000 HP");
  });

  it("keeps follows and wallet events one row each: follows link to the follower, wallet events to the viewer's wallet history", () => {
    const items = groupNotifications(
      [event("f1", "follow", "a", t(9)), event("f2", "follow", "b", t(8)), event("t1", "transfer", "c", t(7), { amount: { units: "1000", symbol: "HIVE" }, memo: "hi", memoEncrypted: false })],
      deps,
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ url: "/@a" });
    expect(items[2]).toMatchObject({ url: "/@me/wallet?history=transfers", amount: { kind: "asset", amount: { units: "1000", symbol: "HIVE" } }, memo: "hi" });
  });

  it("shows at most three avatars but counts everyone", () => {
    const items = groupNotifications(
      ["a", "b", "c", "d", "e"].map((actor, i) => event(`l${i}`, "like", actor, t(9 - i), { target: post })),
      deps,
    );
    expect(items[0].actors).toHaveLength(3);
    expect(items[0].actorCount).toBe(5);
  });
});

describe("filters, unread and the read marker", () => {
  it("leaves out muted accounts always, and automated ones only where they are noise", () => {
    const filters = { muted: new Set(["troll"]), automated: new Set(["bot"]) };
    expect(keepEvent(event("1", "transfer", "troll", t(1)), filters)).toBe(false);
    expect(keepEvent(event("2", "reply", "bot", t(1)), filters)).toBe(false);
    expect(keepEvent(event("3", "like", "bot", t(1)), filters)).toBe(false);
    expect(keepEvent(event("4", "transfer", "bot", t(1)), filters)).toBe(true);
    expect(keepEvent(event("5", "vote", "bot", t(1)), filters)).toBe(true);
  });

  it("counts rows newer than the marker, everything before the first read, capped", () => {
    expect(isUnread(t(5), null)).toBe(true);
    expect(isUnread(t(5), t(5))).toBe(false);
    expect(unreadCount([{ createdAt: t(9) }, { createdAt: t(3) }], t(5))).toBe(1);
    expect(unreadCount(Array.from({ length: 150 }, () => ({ createdAt: t(9) })), null)).toBe(UNREAD_COUNT_CAP);
  });

  it("marks up to the given time, never in the future, and parses cursors strictly", () => {
    const now = new Date(t(30));
    expect(readMarker(t(10), now).toISOString()).toBe(t(10));
    expect(readMarker(t(50), now)).toBe(now);
    expect(readMarker(undefined, now)).toBe(now);
    expect(readMarker("garbage", now)).toBe(now);
    expect(parseNotificationCursor(t(10))).toBe(t(10));
    expect(parseNotificationCursor("x".repeat(50))).toBeNull();
    expect(parseNotificationCursor(42)).toBeNull();
  });
});

describe("marking read on opening", () => {
  const newest = "2026-12-20T11:00:00.000Z";
  it("moves the marker only on All, with the choice on, up to the newest unread row shown", () => {
    expect(autoReadUpTo("all", true, newest, "2026-12-20T10:00:00.000Z")).toBe(newest);
    expect(autoReadUpTo("all", true, newest, null)).toBe(newest);
    expect(autoReadUpTo("all", false, newest, null)).toBeNull();
    expect(autoReadUpTo("likes", true, newest, null)).toBeNull();
    expect(autoReadUpTo("all", true, newest, newest)).toBeNull();
    expect(autoReadUpTo("all", true, undefined, null)).toBeNull();
  });

  it("offers Mark all as read where it still does something", () => {
    expect(offersMarkAllRead("all", true, true)).toBe(false);
    expect(offersMarkAllRead("likes", true, true)).toBe(true);
    expect(offersMarkAllRead("all", false, true)).toBe(true);
    expect(offersMarkAllRead("all", false, false)).toBe(false);
  });

  it("defaults the choice on and reads a stored off", () => {
    expect(settingsOf(null).autoRead).toBe(true);
    expect(settingsOf({ autoRead: false }).autoRead).toBe(false);
  });
});

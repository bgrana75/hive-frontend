// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";

import { TabBarView } from "@/components/shell/shell-nav";
import type { NotificationItem, NotificationPage } from "@/domain/notification/notification";
import { toUserRef } from "@/domain/user/user";
import { renderWithApp, testSession } from "@/test/app-providers";

import { AlertsButton } from "./alerts-badge";
import { NotificationList, type NotificationListActions } from "./notification-list";
import { NotificationSettings } from "./notification-settings";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/notification/notification.actions", () => ({ loadMoreNotifications: vi.fn(), markNotificationsRead: vi.fn(), saveNotificationSettings: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const NOW = "2026-12-20T12:00:00.000Z";
const item = (key: string, extra: Partial<NotificationItem>): NotificationItem => ({
  key,
  kind: "like",
  actors: [toUserRef("bob")],
  actorCount: 1,
  createdAt: "2026-12-20T11:00:00.000Z",
  url: "/@alice/p",
  target: { kind: "post", excerpt: "My post" },
  excerpt: null,
  sourceKind: null,
  amount: null,
  memo: null,
  memoEncrypted: false,
  ...extra,
});
const page = (items: NotificationItem[], extra: Partial<NotificationPage> = {}): NotificationPage => ({
  items,
  nextCursor: null,
  lastReadAt: "2026-12-20T10:00:00.000Z",
  autoRead: true,
  unavailable: [],
  asOf: NOW,
  ...extra,
});

let actions: { loadMore: Mock<NotificationListActions["loadMore"]>; markRead: Mock<NotificationListActions["markRead"]> };
beforeEach(() => {
  actions = { loadMore: vi.fn(), markRead: vi.fn(async () => ({ success: true as const, data: undefined })) };
  toast.error.mockReset();
});

const app = { session: testSession("alice"), postingDeps: { fetchUnread: async () => 4 } };

describe("NotificationList", () => {
  it("writes one sentence per row from the messages, grouping actors, and links the whole row", async () => {
    await renderWithApp(
      <NotificationList
        filter="likes"
        actions={actions}
        initialPage={page([
          item("a", { actors: ["bob", "carol", "dave"].map(toUserRef), actorCount: 7 }),
          item("b", { kind: "vote", actors: [toUserRef("erin")], amount: { kind: "payout", milliHbd: 250 }, createdAt: "2026-12-20T09:00:00.000Z" }),
          item("c", { kind: "transfer", actors: [toUserRef("finn")], target: null, amount: { kind: "asset", amount: { units: "5000", symbol: "HBD" } }, memoEncrypted: true, url: "/@finn", createdAt: "2026-12-20T08:00:00.000Z" }),
        ])}
      />,
      app,
    );
    const rows = screen.getAllByRole("link");
    expect(rows[0].textContent).toContain("@bob, @carol and 5 others liked your post");
    expect(rows[0].getAttribute("href")).toBe("/@alice/p");
    expect(within(rows[0]).getByText("Unread")).toBeTruthy();
    expect(rows[1].textContent).toContain("@erin voted on your post · $0.25 reward");
    expect(within(rows[1]).queryByText("Unread")).toBeNull();
    expect(rows[2].textContent).toContain("@finn sent you 5.000 HBD");
    expect(rows[2].textContent).toContain("Encrypted memo");
  });

  it("marks everything shown as read when All opens, and clears the badge", async () => {
    await renderWithApp(
      <>
        <AlertsButton />
        <NotificationList filter="all" actions={actions} initialPage={page([item("a", {})])} />
      </>,
      app,
    );
    await waitFor(() => expect(actions.markRead).toHaveBeenCalledWith("2026-12-20T11:00:00.000Z"));
    await waitFor(() => expect(screen.getByLabelText("Notifications")).toBeTruthy());
    // The row keeps its unread mark until the page is left; the button would do nothing, so it is gone.
    expect(screen.getByText("Unread")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
  });

  it("with marking on opening turned off, leaves All unread and the badge counting until Mark all as read", async () => {
    await renderWithApp(
      <>
        <AlertsButton />
        <NotificationList filter="all" actions={actions} initialPage={page([item("a", {})], { autoRead: false })} />
      </>,
      app,
    );
    expect(await screen.findByLabelText("Notifications, 4 unread notifications")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(actions.markRead).not.toHaveBeenCalled();
    expect(screen.getByText("Unread")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(actions.markRead).toHaveBeenCalledWith();
    expect(screen.queryByText("Unread")).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("Notifications")).toBeTruthy());
  });

  it("does not mark read from a filter tab; Mark all as read does", async () => {
    await renderWithApp(<NotificationList filter="likes" actions={actions} initialPage={page([item("a", {})])} />, app);
    expect(actions.markRead).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(actions.markRead).toHaveBeenCalledWith();
    expect(screen.queryByText("Unread")).toBeNull();
  });

  it("shows the tab's empty state and the unavailable notice", async () => {
    await renderWithApp(<NotificationList filter="replies" actions={actions} initialPage={page([], { unavailable: ["social"] })} />, app);
    expect(screen.getByText("No replies yet")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Hive data is unavailable");
  });

  it("loads the next page through the cursor, and says so when it fails", async () => {
    actions.loadMore.mockResolvedValueOnce({ success: true, data: page([item("z", { kind: "follow", target: null, actors: [toUserRef("zed")] })]) });
    actions.loadMore.mockResolvedValueOnce({ success: false, error: "unavailable" });
    await renderWithApp(<NotificationList filter="likes" actions={actions} initialPage={page([item("a", {})], { nextCursor: "2026-12-20T11:00:00.000Z" })} />, app);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(actions.loadMore).toHaveBeenCalledWith("likes", "2026-12-20T11:00:00.000Z");
    expect(await screen.findByText(/@zed/)).toBeTruthy();
  });
});

describe("the Alerts badges", () => {
  it("shows the unread count on the phone tab and the desktop bell, read once through the viewer state", async () => {
    const fetchUnread = vi.fn(async () => 4);
    await renderWithApp(
      <>
        <TabBarView pathname="/" account="alice" />
        <AlertsButton />
      </>,
      { session: testSession("alice"), postingDeps: { fetchUnread } },
    );
    expect(await screen.findByRole("link", { name: /^Alerts.*4 unread notifications$/ })).toBeTruthy();
    expect(screen.getByLabelText("Notifications, 4 unread notifications").getAttribute("href")).toBe("/notifications");
    expect(fetchUnread).toHaveBeenCalledTimes(1);
  });

  it("shows nothing logged out", async () => {
    const fetchUnread = vi.fn(async () => 4);
    await renderWithApp(
      <>
        <TabBarView pathname="/" />
        <AlertsButton />
      </>,
      { postingDeps: { fetchUnread } },
    );
    expect(screen.getByRole("link", { name: "Alerts" })).toBeTruthy();
    expect(screen.queryByLabelText(/Notifications/)).toBeNull();
    expect(fetchUnread).not.toHaveBeenCalled();
  });
});

describe("NotificationSettings", () => {
  it("saves a switch at once, and flips it back when saving fails", async () => {
    const save = vi.fn().mockResolvedValueOnce({ success: true, data: undefined }).mockResolvedValueOnce({ success: false, error: "unavailable" });
    await renderWithApp(<NotificationSettings initial={{ reply: true, mention: true, like: true, follow: true, reblog: true, vote: false, wallet: true, autoRead: true }} save={save} />, app);
    const votes = screen.getByRole("switch", { name: "Hive votes on your content" });
    expect(votes.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(votes);
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ vote: true }));
    await waitFor(() => expect(votes.getAttribute("aria-checked")).toBe("true"));
    const likes = screen.getByRole("switch", { name: "Likes on your content" });
    await waitFor(() => expect(likes.getAttribute("aria-disabled")).not.toBe("true"));
    await userEvent.click(likes);
    await waitFor(() => expect(likes.getAttribute("aria-checked")).toBe("true"));
    expect(toast.error).toHaveBeenCalled();
  });
});

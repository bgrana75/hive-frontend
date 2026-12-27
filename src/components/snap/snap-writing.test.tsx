// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult, SentTransaction } from "@/chain";
import { NO_SNAP_FILTER, pendingSnapSummary, type SnapComposeTarget, type SnapFilter, type SnapTimelinePage } from "@/domain/snap/snap";
import { renderWithApp, testSession } from "@/test/app-providers";

import { toCommunityRef } from "@/domain/community/community";

import { SnapComposeCommunity, SnapComposeProvider, type SnapComposeDeps } from "./snap-compose-provider";
import { SnapComposer } from "./snap-composer";
import { SnapTimeline } from "./snap-timeline";

/**
 * Writing a snap: the composer counts characters against the limit, a new snap shows at once at
 * the top of the timeline (Posting…, then Posted) and is sent as the `snap` action into the
 * container's newest post; a refusal takes it back and keeps the text. Broadcast and rendering
 * are replaced.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/snap/snap.actions", () => ({ loadMoreSnaps: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const OK: ChainResult<SentTransaction> = { ok: true, value: { txId: "a".repeat(40), recorded: true } };
const target: SnapComposeTarget = { container: "peak.snaps", permlink: "snap-container-1797900480", source: { container: "peak.snaps", app: "Snaps" } };
const asOf = "2026-12-23T10:00:00.000Z";
const existing = { ...pendingSnapSummary({ author: "carol", permlink: "re-peak-snaps-old", container: "ecency.waves", bodyHtml: "<p>Morning all</p>" }, new Date(asOf)), id: 1 };
const page: SnapTimelinePage = { snaps: [existing], nextCursor: null, asOf };

let send: ReturnType<typeof vi.fn>;
const deps = (): SnapComposeDeps => ({ send: send as unknown as SnapComposeDeps["send"], render: async (body) => `<p>${body}</p>` });

const TRAVEL = toCommunityRef("hive-193552", "Travel Hive");
const BIRDS = toCommunityRef("hive-100001", "Bird Watchers");
const fetchJoined = async () => [{ ...BIRDS, subscribers: 20 }];

/** The community chip beside the Snap button. */
const chip = () => screen.getByLabelText(/^Community: /);

async function renderTimeline(composeTarget: SnapComposeTarget | null = target, filter: SnapFilter = NO_SNAP_FILTER) {
  const community = filter.community === null ? null : filter.community === TRAVEL.name ? TRAVEL : toCommunityRef(filter.community, null);
  return renderWithApp(
    <SnapComposeProvider target={composeTarget} deps={deps()}>
      <SnapComposer />
      <SnapComposeCommunity community={community} />
      <SnapTimeline initialPage={page} filter={filter} />
    </SnapComposeProvider>,
    { session: testSession("alice"), postingDeps: { joined: { fetchJoined } } },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  send = vi.fn(async () => OK);
  toast.error.mockClear();
});

describe("the snaps timeline", () => {
  it("shows each snap with its author, the app it came from and its body", async () => {
    await renderTimeline();
    const card = screen.getByRole("article", { name: "Snap by @carol" });
    expect(within(card).getByText("@carol")).toBeTruthy();
    expect(within(card).getByText("via Waves")).toBeTruthy();
    expect(within(card).getByText("Morning all")).toBeTruthy();
    expect(within(card).getByRole("group", { name: "Hive vote" })).toBeTruthy();
  });
});

describe("writing a snap", () => {
  it("counts characters and refuses more than the limit", async () => {
    const user = userEvent.setup();
    await renderTimeline();
    expect(screen.getByText("0 / 280")).toBeTruthy();
    const field = screen.getByRole("textbox", { name: "Write a snap" });
    await user.click(field);
    await user.paste("x".repeat(281));
    expect(screen.getByRole("alert").textContent).toContain("at most 280 characters");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Snap" }).disabled).toBe(true);
  });

  it("a new snap shows at once at the top, and is sent as the snap action into the newest container post", async () => {
    const user = userEvent.setup();
    await renderTimeline();
    await user.type(screen.getByRole("textbox", { name: "Write a snap" }), "Hello Hive");
    await user.click(screen.getByRole("button", { name: "Snap" }));
    const cards = await screen.findAllByRole("article");
    expect(within(cards[0]).getByText("Hello Hive")).toBeTruthy();
    // Our own default container is not named ("via Snaps" would be on almost every snap).
    expect(within(cards[0]).queryByText("via Snaps")).toBeNull();
    await waitFor(() => expect(send).toHaveBeenCalled());
    const [sender, action, input] = send.mock.calls[0];
    expect(sender).toEqual({ account: "alice", signing: "wallet" });
    expect(action).toBe("snap");
    expect(input).toMatchObject({ container: "peak.snaps", containerPermlink: "snap-container-1797900480", body: "Hello Hive" });
    expect(input.permlink).toMatch(/^re-peak-snaps-[a-z0-9]+$/);
    expect(await within(cards[0]).findByText("Posted")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Write a snap" }).value).toBe("");
  });

  it("a refused snap disappears, the error is told, and the text comes back", async () => {
    send.mockResolvedValueOnce({ ok: false, error: "rc-exhausted" });
    const user = userEvent.setup();
    await renderTimeline();
    await user.type(screen.getByRole("textbox", { name: "Write a snap" }), "Lost?");
    await user.click(screen.getByRole("button", { name: "Snap" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Write a snap" }).value).toBe("Lost?");
  });

  it("names no community by default; a picked one is sent, remembered for the account, and offered next time", async () => {
    const user = userEvent.setup();
    const { unmount } = await renderTimeline();
    expect(chip().getAttribute("title")).toBe("No community");
    await user.click(chip());
    // The search is inside the opened list; the note about where the snap goes waits for a community.
    expect(await screen.findByRole("combobox", { name: "Search communities" })).toBeTruthy();
    expect(screen.queryByText("Posts to Snaps, so it shows there too.")).toBeNull();
    await waitFor(async () =>
      expect((await screen.findAllByRole("option")).map((option) => option.querySelector(".font-medium")?.textContent)).toEqual(["No community", "Bird Watchers"]),
    );
    await user.click(screen.getByRole("option", { name: /Bird Watchers/ }));
    await user.type(screen.getByRole("textbox", { name: "Write a snap" }), "Owl");
    await user.click(screen.getByRole("button", { name: "Snap" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][2]).toMatchObject({ community: "hive-100001" });
    unmount();
    await renderTimeline();
    await waitFor(() => expect(chip().getAttribute("title")).toBe("Bird Watchers"));
    expect(chip().getAttribute("aria-label")).toBe("Community: Bird Watchers");
    await user.click(chip());
    expect(await screen.findByText("Posts to Snaps, so it shows there too.")).toBeTruthy();
  });

  it("the community chip sits in the row of the Snap button, named by what it chooses", async () => {
    await renderTimeline();
    const row = screen.getByRole("button", { name: "Snap" }).parentElement;
    expect(row?.contains(chip())).toBe(true);
    expect(chip().getAttribute("aria-label")).toBe("Community: No community");
    expect(chip().getAttribute("title")).toBe("No community");
    // The helper line is no longer under the box.
    expect(screen.queryByText("Posts to Snaps, so it shows there too.")).toBeNull();
  });

  it("a snap with no community is sent with none", async () => {
    const user = userEvent.setup();
    await renderTimeline();
    await user.type(screen.getByRole("textbox", { name: "Write a snap" }), "Plain");
    await user.click(screen.getByRole("button", { name: "Snap" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][2]).toMatchObject({ community: null });
  });

  it("in a timeline filtered to a community, it is preselected and the new snap shows there at once", async () => {
    window.localStorage.setItem("snap-community:alice", JSON.stringify({ name: BIRDS.name, title: BIRDS.title }));
    const user = userEvent.setup();
    await renderTimeline(target, { container: null, community: TRAVEL.name });
    await waitFor(() => expect(chip().getAttribute("title")).toBe("Travel Hive"));
    await user.type(screen.getByRole("textbox", { name: "Write a snap" }), "Beach day");
    await user.click(screen.getByRole("button", { name: "Snap" }));
    const cards = await screen.findAllByRole("article");
    expect(within(cards[0]).getByText("Beach day")).toBeTruthy();
    expect(send.mock.calls[0][2]).toMatchObject({ community: "hive-193552" });
  });

  it("a new snap in another community (or none) stays out of a timeline filtered to one", async () => {
    const user = userEvent.setup();
    await renderTimeline(target, { container: null, community: TRAVEL.name });
    await waitFor(() => expect(chip().getAttribute("title")).toBe("Travel Hive"));
    await user.click(chip());
    await user.click(await screen.findByRole("option", { name: /No community/ }));
    await user.type(screen.getByRole("textbox", { name: "Write a snap" }), "Elsewhere");
    await user.click(screen.getByRole("button", { name: "Snap" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(screen.queryByText("Elsewhere")).toBeNull();
  });

  it("says posting is off when the container's post could not be read", async () => {
    await renderTimeline(null);
    expect(screen.getByRole("alert").textContent).toContain("Snaps cannot be posted right now");
  });
});

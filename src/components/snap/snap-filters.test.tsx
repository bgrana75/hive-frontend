// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toCommunityRef } from "@/domain/community/community";
import { NO_SNAP_FILTER, type SnapTimelinePage } from "@/domain/snap/snap";
import { renderWithApp } from "@/test/app-providers";

import { SnapFilters } from "./snap-filters";
import { SnapTimeline } from "./snap-timeline";

/**
 * The timeline's filters: the app and the community are URL changes (shareable, back works), the
 * community list leads with communities that have snaps, a filtered timeline loads its later pages
 * under the same filter, and an empty filtered timeline says why.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/snaps" }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
const findCommunities = vi.hoisted(() => vi.fn(async () => ({ success: true, data: [] })));
vi.mock("@/domain/community/community.actions", () => ({ findCommunities }));
const loadMoreSnaps = vi.hoisted(() => vi.fn());
vi.mock("@/domain/snap/snap.actions", () => ({ loadMoreSnaps, loadMoreAuthorSnaps: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const snapie = { community: toCommunityRef("hive-178315", "Snapie"), snaps: 120 };
const threespeak = { community: toCommunityRef("hive-181335", "Threespeak"), snaps: 207 };

beforeEach(() => {
  router.push.mockClear();
  findCommunities.mockClear();
  loadMoreSnaps.mockReset();
});

describe("SnapFilters", () => {
  it("choosing an app goes to its URL, keeping the community", async () => {
    const user = userEvent.setup();
    await renderWithApp(<SnapFilters filter={{ container: null, community: "hive-178315" }} community={snapie.community} withSnaps={[snapie]} />);
    await user.click(screen.getByRole("combobox", { name: "App" }));
    await user.click(await screen.findByRole("option", { name: "Waves" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/snaps?app=waves&community=hive-178315", { scroll: false }));
  });

  it("the community list starts with All, then communities with snaps (most first); choosing one goes to its URL", async () => {
    const user = userEvent.setup();
    await renderWithApp(<SnapFilters filter={{ container: "peak.snaps", community: null }} community={null} withSnaps={[threespeak, snapie]} />);
    const picker = screen.getByRole("combobox", { name: "Community" });
    await user.click(picker);
    const options = await screen.findAllByRole("option");
    // (A community picture without an image shows its initial, hence the leading letter.)
    expect(options.map((option) => option.textContent)).toEqual([
      "All communitiesEvery snap, tagged or not",
      "TThreespeak207 snaps",
      "SSnapie120 snaps",
    ]);
    expect(findCommunities).not.toHaveBeenCalled();
    await user.click(options[2]);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/snaps?app=snaps&community=hive-178315", { scroll: false }));
  });

  it("All communities clears the community", async () => {
    const user = userEvent.setup();
    await renderWithApp(<SnapFilters filter={{ container: null, community: "hive-178315" }} community={snapie.community} withSnaps={[snapie]} />);
    await user.click(screen.getByRole("combobox", { name: "Community" }));
    await user.click(await screen.findByRole("option", { name: /All communities/ }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/snaps", { scroll: false }));
  });
});

const empty: SnapTimelinePage = { snaps: [], nextCursor: null, asOf: "2026-12-23T10:00:00.000Z" };

describe("a filtered timeline", () => {
  it("says why a community has no snaps", async () => {
    await renderWithApp(<SnapTimeline initialPage={empty} filter={{ container: null, community: "hive-140877" }} communityTitle="Draw A Day" />);
    expect(screen.getByText("No snaps in Draw A Day lately")).toBeTruthy();
    expect(screen.getByText(/Waves and Threads do not/)).toBeTruthy();
  });

  it("names the app when only the app is filtered, and both when both are", async () => {
    const { unmount } = await renderWithApp(<SnapTimeline initialPage={empty} filter={{ container: "leothreads", community: null }} />);
    expect(screen.getByText("No snaps from Threads lately")).toBeTruthy();
    unmount();
    await renderWithApp(<SnapTimeline initialPage={empty} filter={{ container: "ecency.waves", community: "hive-178315" }} communityTitle="Snapie" />);
    expect(screen.getByText("No Waves snaps in Snapie lately")).toBeTruthy();
  });

  it("loads later pages under the same filter", async () => {
    const user = userEvent.setup();
    loadMoreSnaps.mockResolvedValue({ success: true, data: empty });
    const page: SnapTimelinePage = { ...empty, snaps: [], nextCursor: "abc" };
    const snap = {
      id: 1,
      author: { name: "carol", avatarUrl: "a", profileUrl: "/@carol" },
      permlink: "re-peak-snaps-x",
      url: "/@carol/re-peak-snaps-x",
      source: { container: "peak.snaps", app: "Snaps" },
      createdAt: "2026-12-23T09:00:00.000Z",
      bodyHtml: "<p>hi</p>",
      replyCount: 0,
      likeCount: 0,
      payout: { amount: "$0.00", paidOut: false, milliHbd: 0 },
    };
    await renderWithApp(<SnapTimeline initialPage={{ ...page, snaps: [snap] }} filter={{ container: "peak.snaps", community: "hive-178315" }} />);
    await user.click(screen.getByRole("button", { name: /Load more/ }));
    await waitFor(() => expect(loadMoreSnaps).toHaveBeenCalledWith("abc", { app: "snaps", community: "hive-178315" }, true));
  });

  it("without a filter, the plain empty state", async () => {
    await renderWithApp(<SnapTimeline initialPage={empty} filter={NO_SNAP_FILTER} />);
    expect(within(document.body).getByText("No snaps yet")).toBeTruthy();
  });
});

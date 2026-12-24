// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ContentPreferences } from "@/domain/content/content-preference";
import { pendingSnapSummary, type SnapTimelinePage } from "@/domain/snap/snap";
import { renderWithApp, testSession } from "@/test/app-providers";

import { SnapTimeline } from "./snap-timeline";

/**
 * The Snaps timeline and "Hide automated comments and snaps": the first page is the shared public
 * one; a viewer who turned the filter off gets the other public variant's first page once their
 * setting is known, and Load more continues in it. Logged out, or with the filter on, nothing more
 * is asked.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
const loadMoreSnaps = vi.hoisted(() => vi.fn());
vi.mock("@/domain/snap/snap.actions", () => ({ loadMoreSnaps, loadMoreAuthorSnaps: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const asOf = "2026-12-23T10:00:00.000Z";
const snap = (id: number, author: string, text: string) => ({
  ...pendingSnapSummary({ author, permlink: `snap-${id}`, container: "peak.snaps", bodyHtml: `<p>${text}</p>` }, new Date(asOf)),
  id,
});
const shared: SnapTimelinePage = { snaps: [snap(1, "carol", "A person's snap")], nextCursor: "c1", asOf };
const withBots: SnapTimelinePage = { snaps: [snap(2, "botty", "Beep, a bot's snap"), snap(1, "carol", "A person's snap")], nextCursor: "c2", asOf };

async function renderTimeline(options: { preferences?: ContentPreferences; loggedIn?: boolean }) {
  const fetchPreferences = vi.fn(async () => options.preferences ?? null);
  await renderWithApp(<SnapTimeline initialPage={shared} />, {
    session: options.loggedIn === false ? null : testSession("alice"),
    postingDeps: { fetchPreferences },
  });
  return fetchPreferences;
}

beforeEach(() => {
  loadMoreSnaps.mockReset();
  loadMoreSnaps.mockImplementation(async (cursor: string | null, _filter: unknown, hideAutomated: boolean) => ({
    success: true,
    data: cursor === null && hideAutomated === false ? withBots : { snaps: [], nextCursor: null, asOf },
  }));
});

describe("the snaps timeline and the automated filter", () => {
  it("logged out: the shared page, nothing more asked", async () => {
    await renderTimeline({ loggedIn: false });
    expect(screen.getByText("A person's snap")).toBeTruthy();
    expect(screen.queryByText("Beep, a bot's snap")).toBeNull();
    expect(loadMoreSnaps).not.toHaveBeenCalled();
  });

  it("filter on (the default): the shared page, and Load more stays in the hiding variant", async () => {
    const user = userEvent.setup();
    const fetchPreferences = await renderTimeline({ preferences: { hideAutomated: true, locale: null } });
    await waitFor(() => expect(fetchPreferences).toHaveBeenCalled());
    expect(loadMoreSnaps).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(loadMoreSnaps).toHaveBeenCalledWith("c1", {}, true);
  });

  it("filter off: the other variant's first page replaces the shared one, and Load more continues in it", async () => {
    const user = userEvent.setup();
    await renderTimeline({ preferences: { hideAutomated: false, locale: null } });
    expect(await screen.findByText("Beep, a bot's snap")).toBeTruthy();
    expect(loadMoreSnaps).toHaveBeenCalledWith(null, {}, false);
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(loadMoreSnaps).toHaveBeenLastCalledWith("c2", {}, false);
  });
});

describe("the snaps timeline and muted accounts", () => {
  it("folds a snap by an account the viewer mutes in place, and Show opens it", async () => {
    const user = userEvent.setup();
    const page: SnapTimelinePage = { snaps: [snap(3, "phisher", "Free tokens here"), snap(1, "carol", "A person's snap")], nextCursor: null, asOf };
    const fetchState = vi.fn(async (query: { muted?: string[] }) => ({
      votes: null,
      follows: null,
      communities: null,
      ...(query.muted ? { muted: Object.fromEntries(query.muted.map((name) => [name, name === "phisher"])) } : {}),
    }));
    await renderWithApp(<SnapTimeline initialPage={page} />, { session: testSession("alice"), postingDeps: { fetchState } });
    expect(await screen.findByText("A snap from a muted account is hidden")).toBeTruthy();
    expect(screen.queryByText("Free tokens here")).toBeNull();
    expect(screen.getByText("A person's snap")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("Free tokens here")).toBeTruthy();
  });
});

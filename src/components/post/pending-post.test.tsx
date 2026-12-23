// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postDigest, type PendingPost } from "@/domain/post/post-publish";
import { renderWithApp, testSession } from "@/test/app-providers";

import { PendingPostSwitch } from "./pending-post";
import { savePendingPost } from "./pending-post-store";

/**
 * The author's view right after posting: never "not found" while the chain and HafSQL catch up;
 * the real page once the server confirms the post is there; an edit shown as edited meanwhile.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
const check = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/@alice/my-trip-x1" }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn(async (body: string) => ({ success: true, data: { html: `<p>${body}</p>` } })) }));
vi.mock("@/domain/post/post-publish.actions", () => ({ checkPostPublished: check }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const URL = "/@alice/my-trip-x1";
const pending = async (mode: PendingPost["mode"]): Promise<PendingPost> => ({
  mode,
  author: "alice",
  permlink: "my-trip-x1",
  title: "My trip",
  body: "Day one",
  tags: ["travel"],
  community: null,
  digest: await postDigest("My trip", "Day one"),
  sentAt: Date.now(),
});

beforeEach(() => {
  window.sessionStorage.clear();
  check.mockReset();
  check.mockResolvedValue({ success: true, data: { published: false } });
  router.refresh.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => vi.useRealTimers());

describe("PendingPostSwitch", () => {
  it("shows the just-sent post instead of 'not found', then refreshes once the server has it", async () => {
    savePendingPost(URL, await pending("create"));
    await renderWithApp(<PendingPostSwitch state="missing"><p>Not found</p></PendingPostSwitch>, { session: testSession() });
    expect(screen.queryByText("Not found")).toBeNull();
    expect(screen.getByRole("heading", { name: "My trip" })).toBeTruthy();
    expect(screen.getByText("Publishing your post…")).toBeTruthy();
    expect(await screen.findByText("Day one")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(check).toHaveBeenCalledWith("my-trip-x1", expect.stringMatching(/^[0-9a-f]{64}$/));
    expect(router.refresh).not.toHaveBeenCalled();
    check.mockResolvedValue({ success: true, data: { published: true } });
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    await waitFor(() => expect(window.sessionStorage.length).toBe(0));
  });

  it("shows the page's own content when this tab sent nothing", async () => {
    await renderWithApp(<PendingPostSwitch state="missing"><p>Not found</p></PendingPostSwitch>);
    expect(screen.getByText("Not found")).toBeTruthy();
  });

  it("on a page that has the post, forgets a pending new post and shows an edit until it is on chain", async () => {
    savePendingPost(URL, await pending("create"));
    await renderWithApp(<PendingPostSwitch state="found" url={URL}><p>Real post</p></PendingPostSwitch>);
    expect(screen.getByText("Real post")).toBeTruthy();
    await waitFor(() => expect(window.sessionStorage.length).toBe(0));

    savePendingPost(URL, { ...(await pending("edit")), title: "My trip (edited)" });
    expect(await screen.findByText("Saving your edit…")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "My trip (edited)" })).toBeTruthy();
    expect(screen.queryByText("Real post")).toBeNull();
  });

  it("says when Hive is slow and offers to check again", async () => {
    savePendingPost(URL, { ...(await pending("create")), sentAt: Date.now() - 61_000 });
    await renderWithApp(<PendingPostSwitch state="missing"><p>Not found</p></PendingPostSwitch>);
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(await screen.findByText(/taking longer than usual/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });
});

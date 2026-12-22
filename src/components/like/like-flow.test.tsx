// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostActions } from "@/components/post/post-actions";
import type { LikeStoreDeps } from "@/components/like/like-store";
import { renderWithApp, testSession } from "@/test/app-providers";

/**
 * The heart end to end in the browser, with the wallet, the server action and the viewer-state
 * endpoint replaced: optimistic change, one batched broadcast, recording, roll back, viewer state.
 */

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/like/like.actions", () => ({ recordLikes: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const payout = { amount: "$1.00", paidOut: false };
const post = (permlink: string, likeCount: number) => ({
  author: { name: "bob", avatarUrl: "", profileUrl: "/@bob" },
  permlink,
  url: `/@bob/${permlink}`,
  title: permlink,
  likeCount,
  replyCount: 0,
  payout,
});

type Fn<K extends keyof LikeStoreDeps> = NonNullable<LikeStoreDeps[K]>;
const makeDeps = () => ({
  fetchStates: vi.fn<Fn<"fetchStates">>(async () => ({})),
  broadcast: vi.fn<Fn<"broadcast">>(async () => ({ ok: true, value: { txId: "a".repeat(40) } })),
  record: vi.fn<Fn<"record">>(async () => ({ success: true })),
  onError: vi.fn<Fn<"onError">>(),
  // Batches are sent at once in tests instead of after the 1.2 s window.
  schedule: vi.fn<Fn<"schedule">>((run) => setTimeout(run, 0)),
});
let deps = makeDeps();

beforeEach(() => {
  deps = makeDeps();
  toast.mockClear();
  toast.error.mockClear();
});

const likeButton = (name: RegExp | string) => screen.getByRole("button", { name });

describe("liking", () => {
  it("fills the heart and adds one at once, then broadcasts one like and records it as pending", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post("p1", 5)} />, { session: testSession(), likeDeps: deps });
    await user.click(likeButton("Like 5"));
    expect(likeButton("Like 6").getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(deps.record).toHaveBeenCalled());
    expect(deps.broadcast).toHaveBeenCalledWith({ account: "alice", signing: "wallet" }, [{ author: "bob", permlink: "p1", action: "like" }]);
    expect(deps.record).toHaveBeenCalledWith([{ author: "bob", permlink: "p1", action: "like" }], "a".repeat(40));
    expect(likeButton("Like 6").getAttribute("aria-pressed")).toBe("true");
  });

  it("rolls the heart back and reports the error when the wallet refuses", async () => {
    deps.broadcast.mockResolvedValueOnce({ ok: false, error: "cancelled" });
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post("p1", 5)} />, { session: testSession(), likeDeps: deps });
    await user.click(likeButton("Like 5"));
    await waitFor(() => expect(deps.onError).toHaveBeenCalledWith("cancelled"));
    expect(likeButton("Like 5").getAttribute("aria-pressed")).toBe("false");
    expect(deps.record).not.toHaveBeenCalled();
  });

  it("sends taps on several items in one transaction, and a tap undone before sending not at all", async () => {
    // Hold the batch until the taps are done.
    let send: (() => void) | undefined;
    deps.schedule.mockImplementation((run) => {
      send = run;
    });
    const user = userEvent.setup();
    await renderWithApp(
      <>
        <PostActions post={post("p1", 10)} />
        <PostActions post={post("p2", 20)} />
        <PostActions post={post("p3", 30)} />
      </>,
      { session: testSession(), likeDeps: deps },
    );
    send?.(); // the viewer-state request
    await user.click(likeButton("Like 10"));
    await user.click(likeButton("Like 20"));
    await user.click(likeButton("Like 30"));
    await user.click(likeButton("Like 31")); // p3 again: cancels its like
    expect(likeButton("Like 30").getAttribute("aria-pressed")).toBe("false");
    await act(async () => send?.());
    expect(deps.broadcast).toHaveBeenCalledTimes(1);
    expect(deps.broadcast).toHaveBeenCalledWith({ account: "alice", signing: "wallet" }, [
      { author: "bob", permlink: "p1", action: "like" },
      { author: "bob", permlink: "p2", action: "like" },
    ]);
  });

  it("loads the viewer's state for every heart on the page in one request", async () => {
    deps.fetchStates.mockResolvedValueOnce({ "bob/p1": { liked: true, count: 9 }, "bob/p2": { liked: false, count: 4 } });
    await renderWithApp(
      <>
        <PostActions post={post("p1", 5)} />
        <PostActions post={post("p2", 2)} />
      </>,
      { session: testSession(), likeDeps: deps },
    );
    await waitFor(() => expect(likeButton("Like 9").getAttribute("aria-pressed")).toBe("true"));
    expect(likeButton("Like 4").getAttribute("aria-pressed")).toBe("false");
    expect(deps.fetchStates).toHaveBeenCalledTimes(1);
    expect(deps.fetchStates).toHaveBeenCalledWith([
      { author: "bob", permlink: "p1" },
      { author: "bob", permlink: "p2" },
    ]);
  });

  it("asks nobody for viewer state and sends nothing when logged out: a tap opens login", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={post("p1", 5)} />, { likeDeps: deps });
    await user.click(likeButton("Like 5"));
    expect(await screen.findByRole("dialog", { name: "Log in" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Like 5", hidden: true }).getAttribute("aria-pressed")).toBe("false");
    expect(deps.fetchStates).not.toHaveBeenCalled();
    expect(deps.broadcast).not.toHaveBeenCalled();
  });
});

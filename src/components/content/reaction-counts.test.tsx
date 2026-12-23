// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostActions } from "@/components/post/post-actions";
import type { VoteStoreDeps } from "@/components/vote/vote-store";
import { toUserRef } from "@/domain/user/user";
import type { VotePower } from "@/domain/vote/vote";
import { likeHeart, renderWithApp, testSession } from "@/test/app-providers";

/**
 * The like and the vote as "action + count" controls, through the real wiring: the icon acts, the
 * number opens who did it. The vote count is read live for the page (one batched request), moves
 * with the viewer's own vote at once and back on a refusal; the likers list loads only when its
 * count is opened, newest first, with "Show more", and shows the viewer's just-made like on top.
 */

const m = vi.hoisted(() => ({ loadLikers: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn(), loadVoters: vi.fn() }));
vi.mock("@/domain/like/likers.actions", () => ({ loadLikers: m.loadLikers }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const power: VotePower = { upMana: 1e14, upMax: 1e14, downMana: 2.5e13, downMax: 2.5e13, rcPercent: 90, reserveRate: 10, hbdPerRshare: 1e-12, asOf: "" };
const post = { author: toUserRef("bob"), permlink: "p1", url: "/@bob/p1", title: "p1", likeCount: 3, replyCount: 0, payout: { amount: "$1.00", paidOut: false, milliHbd: 1000 } };
const OK = { ok: true as const, value: { txId: "a".repeat(40), recorded: true } };
const liker = (name: string, likedAt: string) => ({ liker: toUserRef(name), likedAt });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let send: ReturnType<typeof vi.fn<VoteStoreDeps["send"]>>;
const fetchVoteCounts = vi.fn(async () => ({ "bob/p1": 41 }));

async function render(session = testSession("mengao")) {
  const user = userEvent.setup();
  await renderWithApp(<PostActions post={post} />, {
    session,
    postingDeps: {
      fetchState: async (query) => ({ votes: Object.fromEntries(query.votes.map(({ author, permlink }) => [`${author}/${permlink}`, null])), follows: {}, communities: {} }),
      fetchVoteCounts,
      vote: { send, loadContext: async () => ({ power, preferences: { upPercent: 50, downPercent: 100 } }), savePreferences: async () => undefined },
      schedule: (run) => setTimeout(run, 0),
    },
  });
  return user;
}

const voteCountButton = () => within(screen.getByRole("group", { name: "Hive vote" })).getByRole("button", { name: /Show who voted/ });

beforeEach(() => {
  window.localStorage.clear();
  send = vi.fn<VoteStoreDeps["send"]>(async () => OK);
  fetchVoteCounts.mockClear();
  m.loadLikers.mockReset();
});

describe("the vote count", () => {
  it("is read live for the page in one request and shown next to the up arrow, named with the count", async () => {
    await render();
    await waitFor(() => expect(voteCountButton().getAttribute("aria-label")).toBe("Pending payout $1.00, 41 votes. Show who voted"));
    expect(voteCountButton().textContent).toBe("41$1.00");
    expect(fetchVoteCounts).toHaveBeenCalledTimes(1);
    expect(fetchVoteCounts).toHaveBeenCalledWith([{ author: "bob", permlink: "p1" }]);
  });

  it("adds the viewer's vote at once, takes it back when the wallet refuses, keeps it once sent", async () => {
    const user = await render();
    await waitFor(() => expect(voteCountButton().textContent).toBe("41$1.00"));
    const voteAt50 = async () => {
      await user.click(within(screen.getByRole("group", { name: "Hive vote" })).getByRole("button", { name: "Upvote with your Hive stake" }));
      const control = await screen.findByRole("dialog", { name: "Vote weight" });
      await user.click(await within(control).findByRole("button", { name: "Upvote 50 %" }));
    };
    let refuse: (value: { ok: false; error: "cancelled" }) => void = () => undefined;
    send.mockImplementationOnce(() => new Promise((resolve) => (refuse = resolve)));
    await voteAt50();
    await waitFor(() => expect(voteCountButton().textContent).toMatch(/^42/)); // at once, while the wallet is asked
    refuse({ ok: false, error: "cancelled" });
    await waitFor(() => expect(voteCountButton().textContent).toMatch(/^41/));
    await settle();
    await voteAt50();
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    await settle();
    expect(voteCountButton().textContent).toMatch(/^42/);
  });
});

describe("who liked", () => {
  it("the count opens the list (loaded only then): newest first, Show more after the cursor", async () => {
    m.loadLikers
      .mockResolvedValueOnce({ success: true, data: { likers: [liker("carol", "2026-12-23T11:00:00.000Z")], next: "2026-12-23T11:00:00.000Z~carol", asOf: "2026-12-23T12:00:00.000Z" } })
      .mockResolvedValueOnce({ success: true, data: { likers: [liker("dave", "2026-12-23T10:00:00.000Z")], next: null, asOf: "2026-12-23T12:00:00.000Z" } });
    const user = await render(testSession("mengao"));
    expect(m.loadLikers).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "3 likes. Show who liked" }));
    const dialog = await screen.findByRole("dialog", { name: "3 likes" });
    expect(m.loadLikers).toHaveBeenCalledWith({ author: "bob", permlink: "p1", cursor: null });
    await within(dialog).findByText("@carol");
    await user.click(within(dialog).getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(within(dialog).getAllByRole("listitem").map((row) => row.getAttribute("data-account"))).toEqual(["carol", "dave"]));
    expect(m.loadLikers).toHaveBeenLastCalledWith({ author: "bob", permlink: "p1", cursor: "2026-12-23T11:00:00.000Z~carol" });
    expect(within(dialog).queryByRole("button", { name: "Show more" })).toBeNull();
    expect(within(dialog).getByText("Likes are free and public. They are not Hive votes and pay nothing.")).toBeTruthy();
  });

  it("after the viewer likes, their like is on top of the list at once, marked, and the count went up", async () => {
    m.loadLikers.mockResolvedValue({ success: true, data: { likers: [liker("carol", "2026-12-23T11:00:00.000Z")], next: null, asOf: "2026-12-23T12:00:00.000Z" } });
    const user = await render(testSession("mengao"));
    await user.click(likeHeart(3));
    expect(likeHeart(4).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "4 likes. Show who liked" }));
    const dialog = await screen.findByRole("dialog", { name: "4 likes" });
    await within(dialog).findByText("@carol");
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-account"))).toEqual(["mengao", "carol"]);
    expect(within(rows[0]).getByText("You ·")).toBeTruthy();
  });

  it("no likes: 0 opens the empty state; an error offers a retry", async () => {
    m.loadLikers.mockResolvedValueOnce({ success: false, error: "unavailable" }).mockResolvedValueOnce({ success: true, data: { likers: [], next: null, asOf: "2026-12-23T12:00:00.000Z" } });
    const user = userEvent.setup();
    await renderWithApp(<PostActions post={{ ...post, likeCount: 0 }} />, { postingDeps: { fetchVoteCounts: async () => null } });
    await user.click(screen.getByRole("button", { name: "No likes yet. Show who liked" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Try again" }));
    expect(await within(dialog).findByText("No likes yet.")).toBeTruthy();
    expect(m.loadLikers).toHaveBeenCalledTimes(2);
  });
});

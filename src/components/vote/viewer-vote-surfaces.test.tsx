// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { CommentList } from "@/components/comment/comment-thread";
import { Button } from "@/components/ui/button";
import { CommentThreadProvider } from "@/components/comment/comment-thread-context";
import type { ViewerStateClientDeps } from "@/components/content/viewer-state-client";
import { PostActions } from "@/components/post/post-actions";
import { SnapActions } from "@/components/snap/snap-actions";
import type { CommentNode } from "@/domain/comment/comment";
import { pendingCommentNode } from "@/domain/comment/comment-edits";
import { renderWithApp, testSession } from "@/test/app-providers";

/**
 * Regression (owner, 2026-12-23): a vote the viewer cast earlier in another front-end must show as
 * theirs on every surface. Each surface's badge registers its item, the viewer state answers with
 * the chain's vote, and the up arrow is pressed (a filled circle) with the vote's weight; the weight
 * control then shows the current vote and "Remove vote".
 */

vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/comment/comment.actions", () => ({ loadCommentSource: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const payout = { amount: "$2.01", paidOut: false, milliHbd: 2010 };
const author = { name: "davedickeyyall", avatarUrl: "", profileUrl: "/@davedickeyyall" };

/** The viewer state as the server answers it: an 80 % upvote on `voted`, nothing on the rest. */
function chainState(voted: string) {
  return vi.fn<ViewerStateClientDeps["fetchState"]>(async (query) => ({
    votes: Object.fromEntries(query.votes.map(({ author: a, permlink }) => [`${a}/${permlink}`, `${a}/${permlink}` === voted ? { weight: 8000, rshares: 1.2e12 } : null])),
    follows: Object.fromEntries(query.follows.map((name) => [name, false])),
    communities: Object.fromEntries(query.communities.map((name) => [name, false])),
  }));
}

async function expectVoted(ui: ReactElement, voted: string, fetchState = chainState(voted)) {
  const user = userEvent.setup();
  await renderWithApp(ui, {
    session: testSession("mengao"),
    postingDeps: { fetchState, vote: { loadContext: async () => ({ power: null, preferences: { upPercent: 100, downPercent: 100 } }) }, schedule: (run) => setTimeout(run, 0) },
  });
  const badge = screen.getAllByRole("group", { name: "Hive vote" })[0];
  const up = within(badge).getByRole("button", { name: "Upvote with your Hive stake" });
  await waitFor(() => expect(up.getAttribute("aria-pressed")).toBe("true"));
  expect(up.getAttribute("aria-description")).toBe("You upvoted at 80 %");
  expect(fetchState).toHaveBeenCalledWith(expect.objectContaining({ votes: expect.arrayContaining([{ author: voted.split("/")[0], permlink: voted.split("/")[1] }]) }));
  await user.click(up);
  const control = await screen.findByRole("dialog", { name: "Vote weight" });
  expect(within(control).getByText("You upvoted at 80 %.")).toBeTruthy();
  expect(within(control).getByRole("button", { name: "Remove vote" })).toBeTruthy();
}

describe("a vote cast elsewhere shows as the viewer's on every surface", () => {
  it("a post card and the post page (PostActions)", async () => {
    const post = { author, permlink: "the-christmas-sweater", url: "/@davedickeyyall/the-christmas-sweater", title: "The Christmas sweater..", likeCount: 0, replyCount: 3, payout };
    await expectVoted(<PostActions post={post} />, "davedickeyyall/the-christmas-sweater");
  });

  it("a snap (SnapActions: timeline and snap page)", async () => {
    const snap = { author: { ...author, name: "michupa", profileUrl: "/@michupa" }, permlink: "lkt-mxyxuzfr-hv6dk6pp", url: "/@michupa/lkt-mxyxuzfr-hv6dk6pp", likeCount: 0, replyCount: 0, payout };
    await expectVoted(<SnapActions snap={snap} />, "michupa/lkt-mxyxuzfr-hv6dk6pp");
  });

  it("a comment in a thread", async () => {
    const root = { author: "jrmvprod", permlink: "post" };
    const comment: CommentNode = {
      ...pendingCommentNode({ author: "dupirollo", permlink: "re-jrmvprod-1797961274324", parent: root, depth: 1, now: new Date("2026-12-22T10:00:00Z") }),
      bodyHtml: "<p>nice</p>",
      payout,
    };
    await expectVoted(
      <CommentThreadProvider root={root}>
        <CommentList comments={[comment]} reference="2026-12-23T00:00:00Z" parentKey="jrmvprod/post" />
      </CommentThreadProvider>,
      "dupirollo/re-jrmvprod-1797961274324",
    );
  });

  it("a card registered after the first request went out (Load more, a streamed page) is asked about too", async () => {
    const fetchState = chainState("bob/later");
    const user = userEvent.setup();
    const first = { author: { ...author, name: "alice" }, permlink: "first", url: "/@alice/first", title: "first", likeCount: 0, replyCount: 0, payout };
    const later = { ...first, author: { ...author, name: "bob" }, permlink: "later", url: "/@bob/later", title: "later" };
    function Feed() {
      const [more, setMore] = useState(false);
      return (
        <>
          <PostActions post={first} />
          {more ? <PostActions post={later} /> : <Button onClick={() => setMore(true)}>load more</Button>}
        </>
      );
    }
    await renderWithApp(<Feed />, { session: testSession("mengao"), postingDeps: { fetchState, schedule: (run) => setTimeout(run, 0) } });
    await waitFor(() => expect(fetchState).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: "load more" }));
    const badges = () => screen.getAllByRole("group", { name: "Hive vote" });
    await waitFor(() => expect(within(badges()[1]).getByRole("button", { name: "Upvote with your Hive stake" }).getAttribute("aria-pressed")).toBe("true"));
    expect(fetchState).toHaveBeenCalledTimes(2);
    expect(fetchState).toHaveBeenLastCalledWith(expect.objectContaining({ votes: [{ author: "bob", permlink: "later" }] }));
  });
});

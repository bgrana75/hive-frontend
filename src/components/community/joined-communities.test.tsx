// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toCommunityRef } from "@/domain/community/community";
import { renderWithApp, testSession } from "@/test/app-providers";

import { JoinButton } from "./join-button";
import { JoinedCommunitiesNav, YourCommunitiesCard } from "./joined-communities";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
const submitPostingAction = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/signing/posting.chain", () => ({ submitPostingAction }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const photo = { ...toCommunityRef("hive-194913", "Photography Lovers"), subscribers: 26_267 };
const gaming = { ...toCommunityRef("hive-140217", "Hive Gaming"), subscribers: 16_619 };
const schedule = (run: () => void) => setTimeout(run, 0);

beforeEach(() => {
  submitPostingAction.mockReset();
  submitPostingAction.mockResolvedValue({ ok: true, value: { txId: "a".repeat(40), recorded: true } });
});

describe("Your communities", () => {
  it("lists the viewer's communities in the navigation and on the directory, with Joined pressed", async () => {
    const fetchJoined = vi.fn(async () => [photo, gaming]);
    const fetchState = vi.fn(async () => ({ votes: null, follows: null, communities: { "hive-194913": true, "hive-140217": true } }));
    await renderWithApp(
      <>
        <JoinedCommunitiesNav pathname={photo.url} />
        <YourCommunitiesCard />
      </>,
      { session: testSession("alice"), postingDeps: { fetchState, joined: { fetchJoined }, schedule } },
    );
    // The navigation group and the directory card.
    expect(await screen.findAllByRole("heading", { name: "Your communities" })).toHaveLength(2);
    const navLinks = screen.getAllByRole("link", { name: "Photography Lovers" });
    expect(navLinks.some((link) => link.getAttribute("aria-current") === "page")).toBe(true);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Joined" })).toHaveLength(2));
    // One read shared by both lists.
    expect(fetchJoined).toHaveBeenCalledTimes(1);
  });

  it("shows nothing when logged out, and never reads", async () => {
    const fetchJoined = vi.fn(async () => [photo]);
    await renderWithApp(
      <>
        <JoinedCommunitiesNav pathname={null} />
        <YourCommunitiesCard />
      </>,
      { postingDeps: { joined: { fetchJoined } } },
    );
    expect(screen.queryByText("Your communities")).toBeNull();
    expect(fetchJoined).not.toHaveBeenCalled();
  });

  it("reads the list again after joining through the one posting switch", async () => {
    const user = userEvent.setup();
    const fetchJoined = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([photo]);
    const fetchState = vi.fn(async () => ({ votes: null, follows: null, communities: { "hive-194913": false } }));
    await renderWithApp(
      <>
        <YourCommunitiesCard />
        <JoinButton community="hive-194913" />
      </>,
      { session: testSession("alice"), postingDeps: { fetchState, joined: { fetchJoined }, schedule } },
    );
    await waitFor(() => expect(fetchJoined).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Your community")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Join" }));
    expect(submitPostingAction).toHaveBeenCalledWith(
      expect.objectContaining({ account: "alice" }),
      "community",
      { community: "hive-194913", subscribe: true },
    );
    expect(await screen.findByRole("heading", { name: "Your community" })).toBeTruthy();
    expect(fetchJoined).toHaveBeenCalledTimes(2);
  });
});

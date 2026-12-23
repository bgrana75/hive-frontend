// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { JoinButton } from "@/components/community/join-button";
import { FollowButton } from "@/components/user/follow-button";
import { renderWithApp, testServerSession } from "@/test/app-providers";

import type { FlagStoreDeps } from "./flag-store";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

let send: ReturnType<typeof vi.fn<FlagStoreDeps["send"]>>;
const fetchState = vi.fn(async () => ({ votes: null, follows: { bob: true }, communities: { "hive-1": false } }));
const deps = () => ({ fetchState, flag: { send }, schedule: (run: () => void) => setTimeout(run, 0) });

beforeEach(() => {
  fetchState.mockClear();
  send = vi.fn<FlagStoreDeps["send"]>(async () => ({ ok: true as const, value: { txId: "a".repeat(40), recorded: true } }));
});

describe("Follow and Join", () => {
  it("show the viewer's state from one batched request and toggle it optimistically", async () => {
    const user = userEvent.setup();
    await renderWithApp(
      <>
        <FollowButton account="bob" />
        <JoinButton community="hive-1" />
      </>,
      { session: testServerSession("alice"), postingDeps: deps() },
    );
    expect(await screen.findByRole("button", { name: "Following" })).toBeTruthy();
    expect(fetchState).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Join" }));
    expect(screen.getByRole("button", { name: "Joined" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(send).toHaveBeenCalledWith({ account: "alice", signing: "server" }, "community", "hive-1", true));
  });

  it("rolls back on failure", async () => {
    send.mockResolvedValueOnce({ ok: false, error: "server-signing-off" });
    const user = userEvent.setup();
    await renderWithApp(<FollowButton account="bob" />, { session: testServerSession("alice"), postingDeps: deps() });
    await user.click(await screen.findByRole("button", { name: "Following" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Following" })).toBeTruthy());
    expect(send).toHaveBeenCalledWith(expect.anything(), "follow", "bob", false);
  });

  it("no Follow button on the viewer's own account; logged out a press opens login", async () => {
    await renderWithApp(<FollowButton account="alice" />, { session: testServerSession("alice"), postingDeps: deps() });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("logged out: a press opens login and nothing is fetched or sent", async () => {
    const user = userEvent.setup();
    await renderWithApp(<JoinButton community="hive-1" />, { postingDeps: deps() });
    await user.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByRole("dialog", { name: "Log in" })).toBeTruthy();
    expect(fetchState).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

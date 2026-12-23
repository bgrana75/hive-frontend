// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FlagStoreDeps } from "@/components/content/flag-store";
import { renderWithApp, testServerSession } from "@/test/app-providers";

import { ReblogControl } from "./reblog-control";
import { REBLOG_EXPLAINED_KEY, useReblogControl } from "./use-reblog-control";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
const loadRebloggers = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/reblog/rebloggers.actions", () => ({ loadRebloggers }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

let send: ReturnType<typeof vi.fn<FlagStoreDeps["send"]>>;
let reblogged = false;
const fetchState = vi.fn(async () => ({ votes: null, follows: null, communities: null, reblogs: { "bob/post": reblogged } }));
const deps = () => ({ fetchState, flag: { send }, schedule: (run: () => void) => setTimeout(run, 0) });

/** The control as PostActions wires it. */
function LiveReblog({ author = "bob", count }: { author?: string; count?: number }) {
  const reblog = useReblogControl({ author, permlink: "post" }, count);
  return reblog ? <ReblogControl {...reblog} /> : null;
}

beforeEach(() => {
  reblogged = false;
  window.localStorage.clear();
  fetchState.mockClear();
  loadRebloggers.mockReset();
  send = vi.fn<FlagStoreDeps["send"]>(async () => ({ ok: true as const, value: { txId: "a".repeat(40), recorded: true } }));
});

describe("Reblog", () => {
  it("the first reblog asks for confirmation once; confirming reblogs at once and raises the count", async () => {
    const user = userEvent.setup();
    await renderWithApp(<LiveReblog count={2} />, { session: testServerSession("alice"), postingDeps: deps() });
    await waitFor(() => expect(fetchState).toHaveBeenCalledWith(expect.objectContaining({ reblogs: [{ author: "bob", permlink: "post" }] })));
    await user.click(screen.getByRole("button", { name: "Reblog" }));
    const dialog = await screen.findByRole("dialog", { name: "Reblog this post?" });
    expect(send).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Reblog" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith({ account: "alice", signing: "server" }, "reblog", "bob/post", true));
    expect(screen.getByRole("button", { name: "Reblog" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /3 reblogs/ })).toBeTruthy();
    expect(window.localStorage.getItem(REBLOG_EXPLAINED_KEY)).toBe("1");
  });

  it("cancelling the confirmation sends nothing", async () => {
    const user = userEvent.setup();
    await renderWithApp(<LiveReblog count={0} />, { session: testServerSession("alice"), postingDeps: deps() });
    await user.click(screen.getByRole("button", { name: "Reblog" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Reblog" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("undo needs no confirmation and lowers the count; a failure rolls back", async () => {
    reblogged = true;
    send.mockResolvedValueOnce({ ok: false, error: "server-signing-off" });
    const user = userEvent.setup();
    await renderWithApp(<LiveReblog count={4} />, { session: testServerSession("alice"), postingDeps: deps() });
    await waitFor(() => expect(screen.getByRole("button", { name: "Reblog" }).getAttribute("aria-pressed")).toBe("true"));
    await user.click(screen.getByRole("button", { name: "Reblog" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), "reblog", "bob/post", false));
    await waitFor(() => expect(screen.getByRole("button", { name: "Reblog" }).getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByRole("button", { name: /4 reblogs/ })).toBeTruthy();
  });

  it("after the first confirmation in this browser, a reblog is sent straight away", async () => {
    window.localStorage.setItem(REBLOG_EXPLAINED_KEY, "1");
    const user = userEvent.setup();
    await renderWithApp(<LiveReblog count={0} />, { session: testServerSession("alice"), postingDeps: deps() });
    await user.click(screen.getByRole("button", { name: "Reblog" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.anything(), "reblog", "bob/post", true));
  });

  it("the count opens who reblogged", async () => {
    loadRebloggers.mockResolvedValue({
      success: true,
      data: { rebloggers: [{ reblogger: { name: "carol", displayName: "Carol", avatarUrl: "/a", profileUrl: "/@carol" }, rebloggedAt: "2026-12-23T09:00:00.000Z" }], next: null, asOf: "2026-12-23T10:00:00.000Z" },
    });
    const user = userEvent.setup();
    await renderWithApp(<LiveReblog count={1} />, { session: testServerSession("alice"), postingDeps: deps() });
    await user.click(screen.getByRole("button", { name: /1 reblog\b/ }));
    expect(await screen.findByRole("list", { name: "People who reblogged this" })).toBeTruthy();
    expect(loadRebloggers).toHaveBeenCalledWith({ author: "bob", permlink: "post", cursor: null });
  });

  it("not offered on the viewer's own post; without a count it is the button alone", async () => {
    const { unmount } = await renderWithApp(<LiveReblog author="alice" count={3} />, { session: testServerSession("alice"), postingDeps: deps() });
    expect(screen.queryByRole("button", { name: "Reblog" })).toBeNull();
    unmount();
    await renderWithApp(<LiveReblog />, { session: testServerSession("alice"), postingDeps: deps() });
    expect(screen.getByRole("button", { name: "Reblog" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /reblogs?\b.*Show who/ })).toBeNull();
  });

  it("logged out: a press opens login and nothing is sent", async () => {
    const user = userEvent.setup();
    await renderWithApp(<LiveReblog count={1} />, { postingDeps: deps() });
    await user.click(screen.getByRole("button", { name: "Reblog" }));
    expect(await screen.findByRole("dialog", { name: "Log in" })).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});

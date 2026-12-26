// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toCommunityRef, type CommunitySummary } from "@/domain/community/community";
import { toUserRef } from "@/domain/user/user";
import { renderWithApp, testServerSession } from "@/test/app-providers";

import { CrossPostDialog } from "./cross-post-dialog";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
const find = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/cross-post/cross-post.actions", () => ({ checkCrossPost: vi.fn() }));
vi.mock("@/domain/community/community.actions", () => ({ findCommunities: find }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const OWN: CommunitySummary = { ...toCommunityRef("hive-111", "Photography"), subscribers: 10 };
const OTHER: CommunitySummary = { ...toCommunityRef("hive-222", "Travel"), subscribers: 20 };
const post = { author: toUserRef("bob"), permlink: "my-trip", title: "My trip", community: toCommunityRef("hive-111", "Photography") };

let check: ReturnType<typeof vi.fn>;
let send: ReturnType<typeof vi.fn>;

async function open() {
  await renderWithApp(<CrossPostDialog post={post} open onOpenChange={vi.fn()} deps={{ check, send } as never} />, {
    session: testServerSession("alice"),
    postingDeps: { joined: { fetchJoined: async () => [OWN, OTHER] } },
  });
  return screen.findByRole("dialog", { name: "Cross-post to a community" });
}

async function pick(title: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: "Community" }));
  await user.click(await screen.findByRole("option", { name: new RegExp(title) }));
  return user;
}

beforeEach(() => {
  toast.success.mockClear();
  find.mockReset();
  find.mockResolvedValue({ success: true, data: [] });
  check = vi.fn(async () => ({ success: true, data: { problem: null } }));
  send = vi.fn(async () => ({ ok: true, value: { txId: "a".repeat(40) } }));
});

describe("CrossPostDialog", () => {
  it("says the convention's terms and needs a community before it can send", async () => {
    const dialog = await open();
    expect(within(dialog).getByText(/earns nothing/)).toBeTruthy();
    expect(within(dialog).getByText("Pick a community to see what will be posted.")).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Cross-post" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("refuses the post's own community at once, without asking the server", async () => {
    await open();
    await pick("Photography");
    expect(await screen.findByText("The post is already in this community. Pick another one.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Cross-post" }) as HTMLButtonElement).disabled).toBe(true);
    expect(check).not.toHaveBeenCalled();
  });

  it("reviews, checks, then sends the crossPost action with the trimmed message", async () => {
    await open();
    const user = await pick("Travel");
    expect(screen.getByText("@alice will post “My trip” in Travel, linking to @bob’s post.")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Message (optional)" }), "  Worth a read  ");
    await user.click(screen.getByRole("button", { name: "Cross-post" }));
    const input = { author: "bob", permlink: "my-trip", title: "My trip", community: "hive-222", message: "Worth a read" };
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ account: "alice" }), "crossPost", input));
    expect(check).toHaveBeenCalledWith(input);
    expect(toast.success).toHaveBeenCalledWith("Cross-posted to Travel.", expect.anything());
  });

  it("shows the server's refusal and sends nothing", async () => {
    check.mockResolvedValueOnce({ success: true, data: { problem: "muted" } });
    await open();
    const user = await pick("Travel");
    await user.click(screen.getByRole("button", { name: "Cross-post" }));
    expect(await screen.findByText("You are muted in this community, so you cannot post there.")).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});

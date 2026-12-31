// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithApp, testSession } from "@/test/app-providers";

import { ContentDeleteMenu } from "./content-delete";

/**
 * Deleting one's own post or snap: only the author sees it; the dialog states the chain's rule,
 * asks the chain first, offers Delete only when it allows it (else why, and Edit instead), sends
 * the deleteComment action with the root the chain named, maps the chain's refusal, and leaves the
 * page afterwards.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
const m = vi.hoisted(() => ({ submit: vi.fn(), checkDeletion: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/@alice/my-post" }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/signing/posting.chain", () => ({ submitPostingAction: m.submit }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ checkDeletion: m.checkDeletion }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const ROOT_SELF = { author: "alice", permlink: "my-post" };

beforeEach(() => {
  vi.clearAllMocks();
  m.checkDeletion.mockResolvedValue({ success: true, data: { block: null, root: ROOT_SELF } });
  m.submit.mockResolvedValue({ ok: true, value: { txId: "a".repeat(40), recorded: true } });
});

async function openDialog(props: Partial<Parameters<typeof ContentDeleteMenu>[0]> = {}) {
  const user = userEvent.setup();
  await renderWithApp(
    <ContentDeleteMenu kind="post" author="alice" permlink="my-post" editHref="/submit?edit=my-post" afterDelete="/@alice" {...props} />,
    { session: testSession("alice") },
  );
  await user.click(screen.getByRole("button", { name: "Your post's options" }));
  await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
  return { user, dialog: await screen.findByRole("dialog") };
}

describe("ContentDeleteMenu", () => {
  it("is not there for anyone but the author", async () => {
    await renderWithApp(<ContentDeleteMenu kind="post" author="bob" permlink="x" afterDelete="/" />, { session: testSession("alice") });
    expect(screen.queryByRole("button", { name: "Your post's options" })).toBeNull();
  });

  it("a post's menu lists Edit (a link to the composer) first only with editInMenu, so it never shows twice", async () => {
    const user = userEvent.setup();
    const { unmount } = await renderWithApp(
      <ContentDeleteMenu kind="post" author="alice" permlink="my-post" editHref="/submit?edit=my-post" afterDelete="/@alice" />,
      { session: testSession("alice") },
    );
    await user.click(screen.getByRole("button", { name: "Your post's options" }));
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Delete"]);
    unmount();
    await renderWithApp(
      <ContentDeleteMenu kind="post" author="alice" permlink="my-post" editHref="/submit?edit=my-post" editInMenu afterDelete="/@alice" />,
      { session: testSession("alice") },
    );
    await user.click(screen.getByRole("button", { name: "Your post's options" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Edit", "Delete"]);
    expect(items[0].getAttribute("href")).toBe("/submit?edit=my-post");
  });

  it("states the rule, asks the chain, deletes with the root it named, then leaves the page", async () => {
    const { user, dialog } = await openDialog();
    expect(within(dialog).getByText(/only while it has no replies and no net upvotes/)).toBeTruthy();
    expect(await within(dialog).findByText(/It has no replies and no upvotes yet/)).toBeTruthy();
    expect(m.checkDeletion).toHaveBeenCalledWith("my-post");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({ account: "alice" }), "deleteComment", { permlink: "my-post", root: ROOT_SELF });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/@alice"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("when the chain keeps it: says why and offers Edit instead, no Delete", async () => {
    m.checkDeletion.mockResolvedValue({ success: true, data: { block: "replies", root: ROOT_SELF } });
    const { dialog } = await openDialog();
    expect(await within(dialog).findByText("It already has replies, so Hive keeps it.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Edit instead" }).getAttribute("href")).toBe("/submit?edit=my-post");
    expect(within(dialog).queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("maps the chain's refusal (it changed meanwhile) to the same explanation", async () => {
    m.submit.mockResolvedValue({ ok: false, error: "cannot-delete" });
    const { user, dialog } = await openDialog();
    await within(dialog).findByText(/It has no replies and no upvotes yet/);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await within(dialog).findByText(/Hive refused: it now has replies or upvotes/)).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a snap: no Edit instead, and it may still be tried when the chain could not be asked", async () => {
    m.checkDeletion.mockResolvedValue({ success: false, error: "unavailable" });
    const user = userEvent.setup();
    await renderWithApp(<ContentDeleteMenu kind="snap" author="alice" permlink="s1" afterDelete="/snaps" />, { session: testSession("alice") });
    await user.click(screen.getByRole("button", { name: "Your snap's options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Hive could not be asked right now/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(m.submit).toHaveBeenCalledWith(expect.anything(), "deleteComment", { permlink: "s1", root: { author: "alice", permlink: "s1" } });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/snaps"));
  });
});

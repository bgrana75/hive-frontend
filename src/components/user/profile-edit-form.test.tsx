// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult, SentTransaction } from "@/chain";
import { EMPTY_PROFILE_FIELDS, mergeProfileMetadata, profileMetadataDigest, type EditableProfile } from "@/domain/user/profile-edit";
import { renderWithApp, testSession } from "@/test/app-providers";

import { ProfileEditForm, type ProfileEditDeps } from "./profile-edit-form";

/**
 * The profile editor: field checks, the fresh read right before sending, the merged input the one
 * posting switch receives, the confirmation before replacing metadata that is not JSON, errors,
 * uploads, and waiting for Hive's database before opening the profile. Sending is replaced.
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/settings/profile" }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/signing/posting.chain", () => ({ submitPostingAction: vi.fn() }));
vi.mock("@/domain/user/profile-edit.actions", () => ({ readEditableProfile: vi.fn(), checkProfileUpdated: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

const OK: ChainResult<SentTransaction> = { ok: true, value: { txId: "a".repeat(40), recorded: true } };
const BASE = '{"profile":{"name":"Alice","pinned":"p1"},"tokens":[1]}';
const initial: EditableProfile = { account: "alice", fields: { ...EMPTY_PROFILE_FIELDS, name: "Alice" }, base: BASE, baseValid: true };

type Read = ProfileEditDeps["read"];

function deps(read: Read = async () => ({ success: true, data: initial })) {
  return {
    read: vi.fn<Read>(read),
    send: vi.fn<ProfileEditDeps["send"]>(async () => OK),
    check: vi.fn<ProfileEditDeps["check"]>(async () => ({ success: true, data: { updated: true } })),
    upload: vi.fn<NonNullable<ProfileEditDeps["upload"]>>(async () => ({ ok: true, url: "https://images.hive.blog/up.png" })),
    wait: vi.fn<ProfileEditDeps["wait"]>(async () => {}),
  };
}

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
});

describe("ProfileEditForm", () => {
  it("reads the profile again, sends the merged update through the one switch, waits for Hive's database and opens the profile", async () => {
    const user = userEvent.setup();
    const d = deps();
    // Another app wrote to the metadata since the page loaded: the fresh read is what gets merged.
    const fresh = { ...initial, base: '{"profile":{"name":"Alice"},"newer":true}' };
    d.read.mockResolvedValueOnce({ success: true, data: fresh });
    await renderWithApp(<ProfileEditForm initial={initial} deps={d} />, { session: testSession() });
    const save = screen.getByRole("button", { name: "Save" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByRole("textbox", { name: "Location" }), "Lisbon");
    await user.click(save);
    const fields = { ...initial.fields, location: "Lisbon" };
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/@alice"));
    expect(d.send).toHaveBeenCalledWith(expect.objectContaining({ account: "alice" }), "updateProfile", { fields, base: fresh.base, reset: false });
    const digest = await profileMetadataDigest(mergeProfileMetadata(fresh.base, fields, false) ?? "");
    expect(d.check).toHaveBeenCalledWith(digest);
    expect(d.check).toHaveBeenCalledTimes(1);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("shows each field's problem and sends nothing", async () => {
    const user = userEvent.setup();
    const d = deps();
    await renderWithApp(<ProfileEditForm initial={initial} deps={d} />, { session: testSession() });
    await user.type(screen.getByRole("textbox", { name: "Website" }), "javascript:alert(1)");
    await user.type(screen.getByRole("textbox", { name: /Profile picture/ }), "not a link");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Enter a web address, like example.com or https://example.com.")).toBeTruthy();
    expect(screen.getByText("Enter a link to an image, starting with https://.")).toBeTruthy();
    expect(d.read).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("asks before replacing metadata that is not JSON, and sends a reset only after confirmation", async () => {
    const user = userEvent.setup();
    const broken = { ...initial, base: "{broken", baseValid: false };
    const d = deps(async () => ({ success: true, data: broken }));
    await renderWithApp(<ProfileEditForm initial={broken} deps={d} />, { session: testSession() });
    expect(screen.getByRole("note").textContent).toContain("not valid JSON");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("dialog", { name: "Replace your profile data?" })).toBeTruthy();
    expect(d.send).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Replace and save" }));
    await waitFor(() => expect(d.send).toHaveBeenCalledWith(expect.anything(), "updateProfile", { fields: broken.fields, base: "{broken", reset: true }));
  });

  it("says so when the current profile cannot be read, and when sending fails", async () => {
    const user = userEvent.setup();
    const d = deps(async () => ({ success: false, error: "unavailable" }));
    await renderWithApp(<ProfileEditForm initial={initial} deps={d} />, { session: testSession() });
    await user.type(screen.getByRole("textbox", { name: "Display name" }), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("could not be read from Hive");
    expect(d.send).not.toHaveBeenCalled();

    d.read.mockResolvedValue({ success: true, data: initial });
    d.send.mockResolvedValue({ ok: false, error: "cancelled" });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Cancelled in your wallet: your profile update was not sent."));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("fills an image field from the app's image upload, and shows the upload's error", async () => {
    const user = userEvent.setup();
    const d = deps();
    const { container } = await renderWithApp(<ProfileEditForm initial={initial} deps={d} />, { session: testSession() });
    const [profilePicker, coverPicker] = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    await user.upload(profilePicker, new File(["x"], "me.png", { type: "image/png" }));
    await waitFor(() => expect((screen.getByRole("textbox", { name: /Profile picture/ }) as HTMLInputElement).value).toBe("https://images.hive.blog/up.png"));
    d.upload.mockResolvedValueOnce({ ok: false, error: "too-large" });
    await user.upload(coverPicker, new File(["x"], "c.png", { type: "image/png" }));
    expect(await screen.findByText("That image is too large: the limit is 10 MB.")).toBeTruthy();
  });
});

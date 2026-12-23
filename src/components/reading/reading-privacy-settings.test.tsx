// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { ReadingPrivacySettings } from "./reading-privacy-settings";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast }));
vi.mock("@/domain/reading/reading.actions", () => ({ savePersonalisation: vi.fn(), clearMyReadingHistory: vi.fn() }));

describe("ReadingPrivacySettings", () => {
  it("says what is stored, and turns personalisation off at once", async () => {
    const save = vi.fn(async () => ({ success: true }));
    const user = userEvent.setup();
    renderWithIntl(<ReadingPrivacySettings initial actions={{ save, clear: vi.fn() }} />);
    expect(screen.getByText(/which posts you opened/)).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "Personalise my feed" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await user.click(toggle);
    await waitFor(() => expect(save).toHaveBeenCalledWith(false));
    expect(screen.getByRole("switch", { name: "Personalise my feed" }).getAttribute("aria-checked")).toBe("false");
  });

  it("puts the switch back when saving fails", async () => {
    const save = vi.fn(async () => ({ success: false }));
    const user = userEvent.setup();
    renderWithIntl(<ReadingPrivacySettings initial={false} actions={{ save, clear: vi.fn() }} />);
    await user.click(screen.getByRole("switch", { name: "Personalise my feed" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("switch", { name: "Personalise my feed" }).getAttribute("aria-checked")).toBe("false");
  });

  it("clears the reading history only after the confirmation", async () => {
    const clear = vi.fn(async () => ({ success: true }));
    const user = userEvent.setup();
    renderWithIntl(<ReadingPrivacySettings initial actions={{ save: vi.fn(), clear }} />);
    await user.click(screen.getByRole("button", { name: "Clear my reading history" }));
    expect(clear).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Clear history" }));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
  });
});

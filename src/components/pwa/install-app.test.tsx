// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { InstallBannerView, InstallSettingsView } from "./install-app";

describe("the install entry", () => {
  it("banner: Install runs the install, the close button dismisses", async () => {
    const onInstall = vi.fn();
    const onDismiss = vi.fn();
    renderWithIntl(<InstallBannerView offer="prompt" onInstall={onInstall} onDismiss={onDismiss} />);
    expect(screen.getByRole("complementary", { name: "Install HiveBR" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(onInstall).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("on iPhone, shows the Share → Add to Home Screen steps", async () => {
    renderWithIntl(<InstallSettingsView offer="ios" />);
    await userEvent.click(screen.getByRole("button", { name: "How to install" }));
    const dialog = await screen.findByRole("dialog", { name: "Add HiveBR to your Home Screen" });
    expect(dialog.textContent).toContain("Add to Home Screen");
  });
});

// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

const loadAuthorKe = vi.hoisted(() => vi.fn());
vi.mock("@/domain/user/user.actions", () => ({ loadAuthorKe }));

import { forgetKeReads, ReputationScore } from "./reputation-score";

const details = () => document.querySelector('[data-slot="reputation-details"]');

beforeEach(() => {
  forgetKeReads();
  loadAuthorKe.mockReset();
  loadAuthorKe.mockResolvedValue({ success: true, data: { ke: 1.3449 } });
});

describe("ReputationScore", () => {
  it("is a quiet pill with the score, named for readers, and reads nothing until opened", () => {
    renderWithIntl(<ReputationScore score={72} account="storicious" />);
    const badge = screen.getByRole("button", { name: "Reputation 72" });
    expect(badge.textContent).toBe("72");
    expect(badge.getAttribute("href")).toBeNull();
    expect(details()).toBeNull();
    expect(loadAuthorKe).not.toHaveBeenCalled();
  });

  it("on hover shows the reputation and the account's KE, two decimals, read once", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ReputationScore score={72} account="storicious" />);
    await user.hover(screen.getByRole("button", { name: "Reputation 72" }));
    await waitFor(() => expect(details()?.textContent).toContain("KE 1.34"));
    expect(details()?.textContent).toContain("Reputation 72");
    expect(details()?.textContent).toContain("Rewards earned ÷ Hive Power");
    expect(loadAuthorKe).toHaveBeenCalledTimes(1);
    expect(loadAuthorKe).toHaveBeenCalledWith("storicious");
  });

  it("opens on keyboard focus too, saying it is reading meanwhile", async () => {
    let finish: (value: unknown) => void = () => undefined;
    loadAuthorKe.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderWithIntl(<ReputationScore score={72} account="storicious" />);
    await user.tab();
    await waitFor(() => expect(details()?.textContent).toContain("Reading KE…"));
    await act(async () => finish({ success: true, data: { ke: 0.5 } }));
    await waitFor(() => expect(details()?.textContent).toContain("KE 0.50"));
  });

  it("opens on a press (touch has no hover)", async () => {
    const user = userEvent.setup();
    renderWithIntl(<ReputationScore score={72} account="storicious" />);
    await user.click(screen.getByRole("button", { name: "Reputation 72" }));
    await waitFor(() => expect(details()?.textContent).toContain("KE 1.34"));
  });

  it("shows only the reputation when the read fails or the ratio is undefined, and asks again next time", async () => {
    loadAuthorKe.mockResolvedValueOnce({ success: false, error: "unavailable" });
    const user = userEvent.setup();
    const { unmount } = renderWithIntl(<ReputationScore score={72} account="storicious" />);
    await user.click(screen.getByRole("button", { name: "Reputation 72" }));
    await waitFor(() => expect(details()?.textContent).toBe("Reputation 72"));
    unmount();
    loadAuthorKe.mockResolvedValueOnce({ success: true, data: { ke: null } });
    renderWithIntl(<ReputationScore score={72} account="storicious" />);
    await user.click(screen.getByRole("button", { name: "Reputation 72" }));
    await waitFor(() => expect(loadAuthorKe).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(details()?.textContent).toBe("Reputation 72"));
  });
});

// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import { DraftSaveStatusLine } from "./draft-save-status";

/** The composer's auto-save line: one quiet sentence per state, nothing while the form is empty, a polite live region. */

describe("DraftSaveStatusLine", () => {
  it.each([
    ["saving", "Saving…"],
    ["saved", "Draft saved"],
    ["device", "Couldn't save to your account — kept on this device"],
    ["full", "Your drafts are full — kept on this device. Delete old drafts to save new ones."],
  ] as const)("%s", async (status, text) => {
    await renderWithIntl(<DraftSaveStatusLine status={status} />);
    expect(screen.getByText(text).closest("[aria-live]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("says nothing while idle", async () => {
    const { container } = await renderWithIntl(<DraftSaveStatusLine status="idle" />);
    expect(container.textContent).toBe("");
  });
});

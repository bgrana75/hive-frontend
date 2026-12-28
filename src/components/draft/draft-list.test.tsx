// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { DraftSummary } from "@/domain/draft/draft";
import { renderWithIntl } from "@/test/render";

import { DraftList } from "./draft-list";

/** The drafts list: rows that open the composer, an untitled draft's label, Delete after a confirmation, the empty state. */

vi.mock("@/domain/draft/draft.actions", () => ({ deleteDraftAction: vi.fn(), renameTemplateAction: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const NOW = "2026-12-28T12:00:00.000Z";
const row = (id: string, change: Partial<DraftSummary> = {}): DraftSummary => ({ id, kind: "draft", label: "My trip", community: null, words: 120, updatedAt: "2026-12-28T11:00:00.000Z", ...change });
const A = "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10";
const B = "11111111-1111-4111-8111-111111111111";

describe("DraftList", () => {
  it("lists drafts with their community, words and a link into the composer", async () => {
    await renderWithIntl(<DraftList initial={[row(A), row(B, { label: "" })]} reference={NOW} />);
    expect(screen.getByRole("link", { name: /My trip/ }).getAttribute("href")).toBe(`/submit?draft=${A}`);
    expect(screen.getByText("Untitled draft")).toBeTruthy();
    expect(screen.getAllByText("Your blog")).toHaveLength(2);
    expect(screen.getAllByText("120 words")).toHaveLength(2);
  });

  it("deletes only after the confirmation", async () => {
    const user = userEvent.setup();
    const remove = vi.fn(async () => ({ success: true as const, data: undefined }));
    await renderWithIntl(<DraftList initial={[row(A), row(B, { label: "Other" })]} reference={NOW} remove={remove} />);
    await user.click(screen.getByRole("button", { name: "Delete My trip" }));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByText("“My trip” will be deleted from your account. This cannot be undone.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(A));
    await waitFor(() => expect(screen.queryByRole("link", { name: /My trip/ })).toBeNull());
    expect(screen.getByRole("link", { name: /Other/ })).toBeTruthy();
  });

  it("keeps the row when the delete fails", async () => {
    const user = userEvent.setup();
    const remove = vi.fn(async () => ({ success: false as const, error: "failed" }));
    await renderWithIntl(<DraftList initial={[row(A)]} reference={NOW} remove={remove} />);
    await user.click(screen.getByRole("button", { name: "Delete My trip" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(remove).toHaveBeenCalled());
    // The dialog stays open (the list behind it is hidden from the accessibility tree meanwhile).
    expect(screen.getByRole("link", { name: /My trip/, hidden: true })).toBeTruthy();
  });

  it("templates: a row starts a new post from it, and Rename changes its name", async () => {
    const user = userEvent.setup();
    const rename = vi.fn(async () => ({ success: true as const, data: undefined }));
    await renderWithIntl(<DraftList kind="template" initial={[row(A, { kind: "template", label: "Weekly" })]} reference={NOW} rename={rename} />);
    expect(screen.getByRole("link", { name: /Weekly/ }).getAttribute("href")).toBe(`/submit?template=${A}`);
    await user.click(screen.getByRole("button", { name: "Rename Weekly" }));
    const field = screen.getByRole("textbox", { name: /Template name/ });
    await user.clear(field);
    await user.type(field, "Monthly");
    await user.click(screen.getByRole("button", { name: "Rename" }));
    await waitFor(() => expect(rename).toHaveBeenCalledWith({ id: A, name: "Monthly" }));
    expect(await screen.findByRole("link", { name: /Monthly/ })).toBeTruthy();
  });

  it("templates: none yet says how to make one", async () => {
    await renderWithIntl(<DraftList kind="template" initial={[]} reference={NOW} />);
    expect(screen.getByText("No templates")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New post" })).toBeNull();
  });

  it("says there are none and offers New post", async () => {
    await renderWithIntl(<DraftList initial={[]} reference={NOW} />);
    expect(screen.getByText("No drafts")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New post" }).getAttribute("href")).toBe("/submit");
  });
});

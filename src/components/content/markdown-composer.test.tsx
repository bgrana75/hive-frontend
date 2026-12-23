// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { MarkdownComposer } from "./markdown-composer";

const preview = vi.hoisted(() => vi.fn(async (body: string) => ({ success: true as const, data: { html: `<p>rendered: ${body}</p>` } })));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: preview }));

function Harness({ onSubmit = vi.fn(), maxBytes }: { onSubmit?: () => void; maxBytes?: number }) {
  const [value, setValue] = useState("");
  return <MarkdownComposer value={value} onChange={setValue} onSubmit={onSubmit} submitLabel="Reply" placeholder="Say something" label="Your reply" maxBytes={maxBytes} />;
}

describe("MarkdownComposer", () => {
  it("cannot submit empty text; submits with the button or Ctrl+Enter", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<Harness onSubmit={onSubmit} />);
    expect(screen.getByRole("button", { name: "Reply" }).hasAttribute("disabled")).toBe(true);
    await user.type(screen.getByRole("textbox", { name: "Your reply" }), "hello");
    await user.click(screen.getByRole("button", { name: "Reply" }));
    await user.click(screen.getByRole("textbox", { name: "Your reply" }));
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("formats the selection from the toolbar", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness />);
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your reply" });
    await user.type(field, "hello");
    field.setSelectionRange(0, 5);
    await user.click(screen.getByRole("button", { name: "Bold" }));
    expect(field.value).toBe("**hello**");
  });

  it("previews through the one renderer on the server", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness />);
    await user.type(screen.getByRole("textbox", { name: "Your reply" }), "*hi*");
    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(await screen.findByText("rendered: *hi*")).toBeTruthy();
    expect(preview).toHaveBeenCalledWith("*hi*", "comment");
    await user.click(screen.getByRole("tab", { name: "Write" }));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your reply" }).value).toBe("*hi*");
  });

  it("shows the size limit and blocks text over it (bytes, not characters)", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness maxBytes={10} />);
    await user.type(screen.getByRole("textbox", { name: "Your reply" }), "ééééé");
    await waitFor(() => expect(screen.getByText("10 / 10 bytes")).toBeTruthy());
    await user.type(screen.getByRole("textbox", { name: "Your reply" }), "x");
    expect(screen.getByRole("alert").textContent).toBe("Too long: Hive allows 10 bytes.");
    expect(screen.getByRole("button", { name: "Reply" }).hasAttribute("disabled")).toBe(true);
  });
});

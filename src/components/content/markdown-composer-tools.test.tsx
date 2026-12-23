// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { MarkdownComposer } from "./markdown-composer";

/**
 * The composer's tools: the tool sets per kind of composer, shortcuts, lists on Enter and Tab,
 * the link and image dialogs, a pasted address over a selection, and the post's word count. The
 * text edits themselves are tested in src/lib/markdown-format.test.ts.
 */

vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn(async () => ({ success: true, data: { html: "<p>x</p>" } })) }));

function Harness({ initial = "", variant }: { initial?: string; variant?: "comment" | "post" }) {
  const [value, setValue] = useState(initial);
  return <MarkdownComposer value={value} onChange={setValue} onSubmit={vi.fn()} submitLabel="Post" placeholder="Write" label="Your text" variant={variant} />;
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your text" });
const toolNames = () =>
  within(screen.getByRole("toolbar", { name: "Formatting" }))
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"));

async function setup(initial: string, selection: [number, number], variant?: "comment" | "post") {
  const user = userEvent.setup();
  renderWithIntl(<Harness initial={initial} variant={variant} />);
  field().focus();
  field().setSelectionRange(...selection);
  return user;
}

describe("MarkdownComposer tools", () => {
  it("shows the compact tool set in comments and the full set in posts, from the one config", () => {
    const { unmount } = renderWithIntl(<Harness />);
    expect(toolNames()).toEqual(["Bold", "Italic", "Link", "Quote", "Bulleted list", "Inline code", "Upload an image"]);
    unmount();
    renderWithIntl(<Harness variant="post" />);
    expect(toolNames()).toEqual([
      "Heading",
      "Bold",
      "Italic",
      "Strikethrough",
      "Link",
      "Image",
      "Quote",
      "Bulleted list",
      "Numbered list",
      "Inline code",
      "Code block",
      "Table",
      "Divider",
      "Centre",
    ]);
  });

  it("names each tool's shortcut for assistive technology", () => {
    renderWithIntl(<Harness />);
    expect(screen.getByRole("button", { name: "Bold" }).getAttribute("aria-keyshortcuts")).toBe("Control+B");
    expect(screen.getByRole("button", { name: "Bulleted list" }).getAttribute("aria-keyshortcuts")).toBe("Control+Shift+8");
  });

  it("formats with the keyboard: Ctrl+B, Ctrl+Shift+7", async () => {
    const user = await setup("say hello", [4, 9]);
    await user.keyboard("{Control>}b{/Control}");
    expect(field().value).toBe("say **hello**");
    field().setSelectionRange(0, 0);
    await user.keyboard("{Control>}{Shift>}{Digit7}{/Shift}{/Control}");
    expect(field().value).toBe("say **hello**");
  });

  it("applies line formats from the full set, and headings from their menu", async () => {
    const user = await setup("Title", [2, 2], "post");
    await user.click(screen.getByRole("button", { name: "Heading" }));
    await user.click(await screen.findByRole("menuitem", { name: /Subheading/ }));
    expect(field().value).toBe("### Title");
    field().setSelectionRange(0, 9);
    await user.click(screen.getByRole("button", { name: "Numbered list" }));
    expect(field().value).toBe("1. ### Title");
  });

  it("continues a list on Enter and ends it on an empty item", async () => {
    const user = await setup("- one", [5, 5]);
    await user.keyboard("{Enter}");
    expect(field().value).toBe("- one\n- ");
    await user.keyboard("{Enter}");
    expect(field().value).toBe("- one\n");
  });

  it("indents list items with Tab, and leaves Tab to move focus elsewhere", async () => {
    const user = await setup("- a\n- b", [7, 7]);
    await user.keyboard("{Tab}");
    expect(field().value).toBe("- a\n  - b");
    expect(document.activeElement).toBe(field());
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(field().value).toBe("- a\n- b");
    field().setSelectionRange(0, 0);
    await user.clear(field());
    await user.type(field(), "plain");
    await user.keyboard("{Tab}");
    expect(field().value).toBe("plain");
    expect(document.activeElement).not.toBe(field());
  });

  it("links the selection through the link dialog (Ctrl+K), and refuses an address that is not one", async () => {
    const user = await setup("read the docs", [9, 13]);
    await user.keyboard("{Control>}k{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Insert a link" });
    expect(within(dialog).getByRole<HTMLInputElement>("textbox", { name: /Text/ }).value).toBe("docs");
    const address = within(dialog).getByRole("textbox", { name: /Address/ });
    await user.type(address, "not a link");
    await user.click(within(dialog).getByRole("button", { name: "Insert link" }));
    expect(within(dialog).getByText("Enter a web address, such as https://example.com.")).toBeTruthy();
    await user.clear(address);
    await user.type(address, "example.com/guide");
    await user.click(within(dialog).getByRole("button", { name: "Insert link" }));
    expect(field().value).toBe("read the [docs](https://example.com/guide)");
  });

  it("inserts an image from its address with a description and a position", async () => {
    const user = await setup("Intro", [5, 5], "post");
    await user.click(screen.getByRole("button", { name: "Image" }));
    const dialog = await screen.findByRole("dialog", { name: "Insert an image" });
    await user.type(within(dialog).getByRole("textbox", { name: /Image address/ }), "https://images.hive.blog/a.jpg");
    await user.type(within(dialog).getByRole("textbox", { name: /Description/ }), "A cat");
    await user.click(within(dialog).getByRole("radio", { name: "Centred" }));
    await user.click(within(dialog).getByRole("button", { name: "Insert image" }));
    expect(field().value).toBe("Intro\n\n<center>\n\n![A cat](https://images.hive.blog/a.jpg)\n\n</center>\n\n");
  });

  it("links selected text when an address is pasted over it; other pastes are plain", async () => {
    const user = await setup("see docs", [4, 8]);
    await user.paste("https://example.com");
    expect(field().value).toBe("see [docs](https://example.com)");
    field().setSelectionRange(0, 0);
    await user.paste("plain ");
    expect(field().value).toBe("plain see [docs](https://example.com)");
  });

  it("inserts a starter table with the first header selected", async () => {
    const user = await setup("", [0, 0], "post");
    await user.click(screen.getByRole("button", { name: "Table" }));
    expect(field().value).toBe("| Column 1 | Column 2 |\n| --- | --- |\n|   |   |\n|   |   |\n\n");
    expect(field().value.slice(field().selectionStart, field().selectionEnd)).toBe("Column 1");
    // Typing goes into the selected header at once.
    await user.keyboard("Name");
    expect(field().value.startsWith("| Name | Column 2 |")).toBe(true);
  });

  it("puts the caret where each edit leaves it, at once, so typing lands there", async () => {
    const user = await setup("", [0, 0], "post");
    await user.click(screen.getByRole("button", { name: "Bold" }));
    await user.keyboard("strong");
    expect(field().value).toBe("**strong**");
    await user.keyboard("{End} and");
    field().setSelectionRange(0, 0);
    await user.click(screen.getByRole("button", { name: "Heading" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Heading/ }));
    await user.keyboard("A ");
    expect(field().value).toBe("## A **strong** and");
    field().setSelectionRange(field().value.length, field().value.length);
    await user.keyboard("{Control>}k{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Insert a link" });
    await user.type(within(dialog).getByRole("textbox", { name: /Address/ }), "https://a.io");
    await user.click(within(dialog).getByRole("button", { name: "Insert link" }));
    await user.keyboard("!");
    expect(field().value).toBe("## A **strong** and[https://a.io](https://a.io)!");
  });

  it("shows a post's word count and reading time, not a comment's", () => {
    const words = Array.from({ length: 460 }, () => "word").join(" ");
    const { unmount } = renderWithIntl(<Harness initial={words} variant="post" />);
    expect(screen.getByText("460 words · 2 min read")).toBeTruthy();
    unmount();
    renderWithIntl(<Harness initial={words} />);
    expect(screen.queryByText(/min read/)).toBeNull();
  });
});

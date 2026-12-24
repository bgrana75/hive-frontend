// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { MarkdownComposer } from "./markdown-composer";

/**
 * @mention and #tag suggestions in the one composer: what is asked (nothing below two characters),
 * the keys while the list is open (Up / Down, Enter / Tab accept, Escape closes and leaves the text),
 * that no key is taken while it is closed, and that accepting is an undo-keeping edit.
 */

vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));

const person = (name: string) => ({ name, displayName: name, avatarUrl: "", profileUrl: `/@${name}`, reputation: 50, about: null, followers: 1, recentPosts: 0 });
const fetchMock = vi.fn(async (url: string) => {
  const q = new URL(url, "http://localhost").searchParams.get("q") ?? "";
  return new Response(
    JSON.stringify({
      communities: [],
      people: [person(`${q}ice`), person(`${q}fred`)],
      topics: [{ tag: `${q}vel`, url: `/t/${q}vel`, posts: 12 }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
});

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function Harness({ onSubmit = vi.fn(), initial = "" }: { onSubmit?: () => void; initial?: string }) {
  const [value, setValue] = useState(initial);
  return <MarkdownComposer value={value} onChange={setValue} onSubmit={onSubmit} submitLabel="Post" placeholder="Write" label="Your text" />;
}

const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your text" });

describe("MarkdownComposer suggestions", () => {
  it("asks nothing for one character; from two, suggests people after @ and topics after #", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness />);
    await user.type(field(), "hi @a");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(fetchMock).not.toHaveBeenCalled();
    await user.type(field(), "l");
    expect(await screen.findByRole("option", { name: /@alice/ })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/search/suggest?q=al", expect.anything());
    expect(field().getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0].id);
    await user.type(field(), " #tra");
    expect(await screen.findByRole("option", { name: /#travel/ })).toBeTruthy();
  });

  it("Down moves, Enter accepts and replaces only the fragment", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness />);
    await user.type(field(), "hi @al");
    await screen.findByRole("option", { name: /@alice/ });
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: /@alfred/ }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Enter}");
    expect(field().value).toBe("hi @alfred ");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("Tab accepts too; Escape closes the list and leaves the text alone", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Harness />);
    await user.type(field(), "#tra");
    await screen.findByRole("option", { name: /#travel/ });
    await user.keyboard("{Tab}");
    expect(field().value).toBe("#travel ");
    await user.type(field(), "@al");
    await screen.findByRole("option", { name: /@alice/ });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field().value).toBe("#travel @al");
    // Closed for this fragment: typing on does not bring it back.
    await user.type(field(), "i");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("takes no key while closed: Enter continues a list, Ctrl+Enter posts", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<Harness onSubmit={onSubmit} initial="- one" />);
    field().focus();
    field().setSelectionRange(5, 5);
    await user.keyboard("{Enter}");
    expect(field().value).toBe("- one\n- ");
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("Ctrl+Enter still posts while the list is open", async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    renderWithIntl(<Harness onSubmit={onSubmit} />);
    await user.type(field(), "hi @al");
    await screen.findByRole("option", { name: /@alice/ });
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(field().value).toBe("hi @al");
  });

  it("accepting goes through the browser's insertText (the undo-keeping path), replacing only the fragment", async () => {
    const execCommand = vi.fn((command: string, _ui?: boolean, text?: string) => {
      const element = document.activeElement as HTMLTextAreaElement;
      if (command !== "insertText" || text === undefined) return false;
      element.setRangeText(text, element.selectionStart, element.selectionEnd, "end");
      element.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    try {
      const user = userEvent.setup();
      renderWithIntl(<Harness />);
      await user.type(field(), "hi @al and");
      // The caret moves back to the end of "@al" (the list follows the caret).
      await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}");
      await screen.findByRole("option", { name: /@alice/ });
      await user.click(screen.getByRole("option", { name: /@alice/ }));
      await waitFor(() => expect(field().value).toBe("hi @alice and"));
      expect(execCommand).toHaveBeenCalledWith("insertText", false, expect.stringContaining("ice"));
      expect(document.activeElement).toBe(field());
    } finally {
      Reflect.deleteProperty(document, "execCommand");
    }
  });
});

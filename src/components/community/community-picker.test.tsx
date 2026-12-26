// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toCommunityRef, type CommunityRef, type CommunitySummary } from "@/domain/community/community";
import { renderWithIntl } from "@/test/render";

import { CommunityPicker } from "./community-picker";

/**
 * The "Post to" picker: the blog, then every joined community A to Z (no truncation), a loading
 * line and a hint with none joined, and typing still reaching communities the author never joined.
 * The search is replaced (findCommunities).
 */

const find = vi.hoisted(() => vi.fn());
vi.mock("@/domain/community/community.actions", () => ({ findCommunities: find }));

const TOPICS = ["Photography", "Travel", "Cooking", "Music", "Gaming", "Books", "Art", "Science", "Hiking", "Coffee", "Cycling", "Gardening"];
/** 36 joined communities in subscription order (as the store delivers them), not by title. */
const JOINED: CommunitySummary[] = Array.from({ length: 36 }, (_, index) => ({
  ...toCommunityRef(`hive-${100001 + index}`, `${TOPICS[index % TOPICS.length]} ${Math.floor(index / TOPICS.length) + 1}`),
  subscribers: 100 + index,
}));
const WRITERS: CommunitySummary = { ...toCommunityRef("hive-200001", "Writers Guild"), subscribers: 900 };

beforeEach(() => {
  find.mockReset();
  find.mockResolvedValue({ success: true, data: [WRITERS] });
});

function renderPicker(joined: readonly CommunitySummary[] | null | undefined, value: CommunityRef | null = null) {
  const onChange = vi.fn();
  renderWithIntl(<CommunityPicker account="alice" joined={joined} value={value} onChange={onChange} aria-label="Post to" />);
  return { onChange };
}

/** The picker as forms use it: the chosen community kept in the parent's state. */
function Controlled({ onChange, none }: { onChange: (community: CommunityRef | null) => void; none?: boolean }) {
  const [value, setValue] = useState<CommunityRef | null>(null);
  return (
    <CommunityPicker
      account="alice"
      joined={JOINED.slice(0, 3)}
      none={none ? { label: "No community", detail: "Shown in every snaps timeline" } : undefined}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      aria-label="Post to"
    />
  );
}

const optionTitles = async () =>
  (await screen.findAllByRole("option")).map((option) => option.querySelector(".font-medium")?.textContent ?? "");

describe("CommunityPicker with a community required (a cross-post's target)", () => {
  it("offers no blog choice and starts with nothing picked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<CommunityPicker account="alice" joined={JOINED.slice(0, 2)} required value={null} onChange={vi.fn()} aria-label="Community" />);
    const field = screen.getByRole("combobox", { name: "Community" });
    expect((field as HTMLInputElement).value).toBe("");
    await user.click(field);
    expect(await optionTitles()).toEqual([JOINED[0].title, JOINED[1].title].sort());
  });
});

describe("CommunityPicker in Post to mode", () => {
  it("lists the blog, then every joined community A to Z, without searching", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED);
    await user.click(screen.getByRole("combobox", { name: "Post to" }));
    const titles = await optionTitles();
    expect(titles).toHaveLength(37);
    expect(titles[0]).toBe("My blog");
    const expected = JOINED.map((community) => community.title).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    expect(titles.slice(1)).toEqual(expected);
    expect(titles.slice(1, 4)).toEqual(["Art 1", "Art 2", "Art 3"]);
    expect(screen.getByText("Your communities")).toBeTruthy();
    expect(find).not.toHaveBeenCalled();
  });

  it("says the joined communities are loading", async () => {
    const user = userEvent.setup();
    renderPicker(undefined);
    await user.click(screen.getByRole("combobox", { name: "Post to" }));
    expect(await screen.findByText("Loading your communities…")).toBeTruthy();
    expect((await optionTitles())).toEqual(["My blog"]);
  });

  it("with none joined, says so and offers the most subscribed", async () => {
    const user = userEvent.setup();
    renderPicker([]);
    await user.click(screen.getByRole("combobox", { name: "Post to" }));
    expect(await screen.findByText("You have not joined any community yet. Type to search them all.")).toBeTruthy();
    await waitFor(async () => expect(await optionTitles()).toEqual(["My blog", "Writers Guild"]));
    expect(screen.getByText("Popular communities")).toBeTruthy();
    expect(find).toHaveBeenCalledWith("");
  });

  it("typing searches every community, including ones the author never joined", async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker(JOINED);
    const input = screen.getByRole("combobox", { name: "Post to" });
    await user.click(input);
    await user.clear(input);
    await user.type(input, "writ", { skipClick: true });
    await waitFor(() => expect(find).toHaveBeenCalledWith("writ"));
    await user.click(await screen.findByRole("option", { name: /Writers Guild/ }));
    expect(onChange).toHaveBeenCalledWith(toCommunityRef("hive-200001", "Writers Guild"));
  });

  it("keeps a preselected community the author never joined, right after the blog", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED, toCommunityRef("hive-200001", "Writers Guild"));
    expect(screen.getByRole<HTMLInputElement>("combobox", { name: "Post to" }).value).toBe("Writers Guild");
    await user.click(screen.getByRole("button", { name: "Show communities" }));
    const titles = await optionTitles();
    expect(titles.slice(0, 3)).toEqual(["My blog", "Writers Guild", "Art 1"]);
    expect(titles).toHaveLength(38);
  });

  // Arrow keys moving the highlight and scrolling the list need layout: checked in a real browser.
  it("opens from the keyboard and closes on Escape with focus kept in the field", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED);
    const input = screen.getByRole("combobox", { name: "Post to" });
    input.focus();
    await user.keyboard("{ArrowDown}");
    expect(await screen.findAllByRole("option")).toHaveLength(37);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(document.activeElement).toBe(input);
  });

  it("keeps what the author types (the field is not reset to the chosen label on each render)", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED, toCommunityRef("hive-100002", "Travel 1"));
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Post to" });
    await user.click(input);
    await user.clear(input);
    await user.type(input, "gard", { skipClick: true });
    expect(input.value).toBe("gard");
    await waitFor(() => expect(find).toHaveBeenLastCalledWith("gard"));
    expect(input.value).toBe("gard");
  });
});

describe("CommunityPicker as a form control (the parent keeps the value)", () => {
  // Owner's report (2026-12-25): choosing a searched community the author never joined went back to "My blog".
  it.each([false, true])("a searched community not in the first list stays chosen, by pointer (snap mode: %s)", async (none) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<Controlled onChange={onChange} none={none} />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Post to" });
    await user.click(input);
    await user.clear(input);
    await user.type(input, "writ", { skipClick: true });
    await user.click(await screen.findByRole("option", { name: /Writers Guild/ }));
    await waitFor(() => expect(input.value).toBe("Writers Guild"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(toCommunityRef("hive-200001", "Writers Guild"));
  });

  it("a searched community stays chosen from the keyboard (arrows and Enter)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<Controlled onChange={onChange} />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Post to" });
    await user.click(input);
    await user.clear(input);
    await user.type(input, "writ", { skipClick: true });
    await screen.findByRole("option", { name: /Writers Guild/ });
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(input.value).toBe("Writers Guild"));
    expect(onChange).toHaveBeenLastCalledWith(toCommunityRef("hive-200001", "Writers Guild"));
  });

  it("opening the picker and typing starts a fresh query instead of adding to the chosen label", async () => {
    const user = userEvent.setup();
    renderWithIntl(<Controlled onChange={vi.fn()} />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Post to" });
    expect(input.value).toBe("My blog");
    await user.click(input);
    await user.keyboard("writ");
    expect(input.value).toBe("writ");
    await waitFor(() => expect(find).toHaveBeenLastCalledWith("writ"));
    expect(await screen.findByRole("option", { name: /Writers Guild/ })).toBeTruthy();
  });
});

describe("CommunityPicker as a filter", () => {
  it("offers All, then the suggestions, and typing reaches any community", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(
      <CommunityPicker
        all={{ label: "All communities", detail: "Every snap" }}
        suggestions={[{ ...toCommunityRef("hive-100001", "Photography 1"), detail: "12 snaps" }]}
        value={null}
        onChange={onChange}
        aria-label="Community"
      />,
    );
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Community" });
    await user.click(input);
    expect(await optionTitles()).toEqual(["All communities", "Photography 1"]);
    await user.clear(input);
    await user.type(input, "writ", { skipClick: true });
    expect(input.value).toBe("writ");
    await user.click(await screen.findByRole("option", { name: /Writers Guild/ }));
    expect(onChange).toHaveBeenCalledWith(toCommunityRef("hive-200001", "Writers Guild"));
  });
});

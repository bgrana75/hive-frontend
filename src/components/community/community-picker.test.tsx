// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { toCommunityRef, type CommunityRef, type CommunitySummary } from "@/domain/community/community";
import { renderWithIntl } from "@/test/render";

import { CommunityPicker } from "./community-picker";

/**
 * Where to post: "No community", then every joined community A to Z (no truncation), a loading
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
const POST_NONE = { label: "No community", detail: "A post on your blog only" };
const SNAP_NONE = { label: "No snap community", detail: "Shown in every snaps timeline" };

beforeEach(() => {
  find.mockReset();
  find.mockResolvedValue({ success: true, data: [WRITERS] });
});

function renderPicker(joined: readonly CommunitySummary[] | null | undefined, value: CommunityRef | null = null) {
  const onChange = vi.fn();
  renderWithIntl(<CommunityPicker account="alice" joined={joined} none={POST_NONE} value={value} onChange={onChange} aria-label="Community" />);
  return { onChange };
}

/** The picker as forms use it: the chosen community kept in the parent's state. */
function Controlled({ onChange, snap = false, compact = false }: { onChange: (community: CommunityRef | null) => void; snap?: boolean; compact?: boolean }) {
  const [value, setValue] = useState<CommunityRef | null>(null);
  return (
    <CommunityPicker
      account="alice"
      joined={JOINED.slice(0, 3)}
      none={snap ? SNAP_NONE : POST_NONE}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      aria-label="Community"
      compact={compact ? { label: (name) => `Community: ${name}`, note: value ? "Posts to Snaps, so it shows there too." : null } : undefined}
    />
  );
}

const optionTitles = async () =>
  (await screen.findAllByRole("option")).map((option) => option.querySelector(".font-medium")?.textContent ?? "");

describe("CommunityPicker with a community required (a cross-post's target)", () => {
  it("offers no null choice and starts with nothing picked", async () => {
    const user = userEvent.setup();
    renderWithIntl(<CommunityPicker account="alice" joined={JOINED.slice(0, 2)} required value={null} onChange={vi.fn()} aria-label="Community" />);
    const field = screen.getByRole("combobox", { name: "Community" });
    expect((field as HTMLInputElement).value).toBe("");
    await user.click(field);
    expect(await optionTitles()).toEqual([JOINED[0].title, JOINED[1].title].sort());
  });
});

describe("CommunityPicker choosing a post's community", () => {
  it("lists No community, then every joined community A to Z, without searching", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED);
    await user.click(screen.getByRole("combobox", { name: "Community" }));
    const titles = await optionTitles();
    expect(titles).toHaveLength(37);
    expect(titles[0]).toBe("No community");
    const expected = JOINED.map((community) => community.title).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    expect(titles.slice(1)).toEqual(expected);
    expect(titles.slice(1, 4)).toEqual(["Art 1", "Art 2", "Art 3"]);
    expect(screen.getByText("Your communities")).toBeTruthy();
    expect(find).not.toHaveBeenCalled();
  });

  it("says the joined communities are loading", async () => {
    const user = userEvent.setup();
    renderPicker(undefined);
    await user.click(screen.getByRole("combobox", { name: "Community" }));
    expect(await screen.findByText("Loading your communities…")).toBeTruthy();
    expect((await optionTitles())).toEqual(["No community"]);
  });

  it("with none joined, says so and offers the most subscribed", async () => {
    const user = userEvent.setup();
    renderPicker([]);
    await user.click(screen.getByRole("combobox", { name: "Community" }));
    expect(await screen.findByText("You have not joined any community yet. Type to search them all.")).toBeTruthy();
    await waitFor(async () => expect(await optionTitles()).toEqual(["No community", "Writers Guild"]));
    expect(screen.getByText("Popular communities")).toBeTruthy();
    expect(find).toHaveBeenCalledWith("");
  });

  it("typing searches every community, including ones the author never joined", async () => {
    const user = userEvent.setup();
    const { onChange } = renderPicker(JOINED);
    const input = screen.getByRole("combobox", { name: "Community" });
    await user.click(input);
    await user.clear(input);
    await user.type(input, "writ", { skipClick: true });
    await waitFor(() => expect(find).toHaveBeenCalledWith("writ"));
    await user.click(await screen.findByRole("option", { name: /Writers Guild/ }));
    expect(onChange).toHaveBeenCalledWith(toCommunityRef("hive-200001", "Writers Guild"));
  });

  it("keeps a preselected community the author never joined, right after No community", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED, toCommunityRef("hive-200001", "Writers Guild"));
    expect(screen.getByRole<HTMLInputElement>("combobox", { name: "Community" }).value).toBe("Writers Guild");
    await user.click(screen.getByRole("button", { name: "Show communities" }));
    const titles = await optionTitles();
    expect(titles.slice(0, 3)).toEqual(["No community", "Writers Guild", "Art 1"]);
    expect(titles).toHaveLength(38);
  });

  // Arrow keys moving the highlight and scrolling the list need layout: checked in a real browser.
  it("opens from the keyboard and closes on Escape with focus kept in the field", async () => {
    const user = userEvent.setup();
    renderPicker(JOINED);
    const input = screen.getByRole("combobox", { name: "Community" });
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
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Community" });
    await user.click(input);
    await user.clear(input);
    await user.type(input, "gard", { skipClick: true });
    expect(input.value).toBe("gard");
    await waitFor(() => expect(find).toHaveBeenLastCalledWith("gard"));
    expect(input.value).toBe("gard");
  });
});

describe("CommunityPicker as a form control (the parent keeps the value)", () => {
  // Owner's report (2026-12-25): choosing a searched community the author never joined went back to the null choice.
  it.each([false, true])("a searched community not in the first list stays chosen, by pointer (snap mode: %s)", async (snap) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<Controlled onChange={onChange} snap={snap} />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Community" });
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
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Community" });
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
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Community" });
    expect(input.value).toBe("No community");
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

describe("CommunityPicker as a compact chip (the snap composer)", () => {
  it("opens from the keyboard, searches inside the list, and picks with arrows and Enter; the note follows the choice", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderWithIntl(<Controlled onChange={onChange} snap compact />);
    const chip = screen.getByLabelText("Community: No snap community");
    expect(screen.queryByRole("combobox", { name: "Search communities" })).toBeNull();
    chip.focus();
    await user.keyboard("{Enter}");
    const search = await screen.findByRole("combobox", { name: "Search communities" });
    expect((await optionTitles())[0]).toBe("No snap community");
    expect(screen.queryByText("Posts to Snaps, so it shows there too.")).toBeNull();
    await user.click(search);
    await user.keyboard("writ");
    await screen.findByRole("option", { name: /Writers Guild/ });
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(screen.getByLabelText("Community: Writers Guild").getAttribute("title")).toBe("Writers Guild"));
    expect(onChange).toHaveBeenLastCalledWith(toCommunityRef("hive-200001", "Writers Guild"));
    await user.click(screen.getByLabelText("Community: Writers Guild"));
    expect(await screen.findByText("Posts to Snaps, so it shows there too.")).toBeTruthy();
  });
});

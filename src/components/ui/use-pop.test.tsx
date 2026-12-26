// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ActionBar } from "@/components/content/action-bar";
import { VoteBadge } from "@/components/vote/vote-badge";
import { renderWithIntl } from "@/test/render";

/** The small pop: Save when the reader saves, the vote arrow when the reader votes; never when state just arrives. */

vi.mock("@/components/ui/use-element-width", () => ({ useElementWidth: () => 1200 }));

const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
beforeEach(() => {
  animate.mockClear();
  Element.prototype.animate = animate as unknown as Element["animate"];
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

describe("vote pop", () => {
  it("pops the arrow when the reader's vote starts sending, not when it arrives with the page", () => {
    const { rerender } = renderWithIntl(<VoteBadge amount="$1.00" />);
    rerender(<VoteBadge amount="$1.00" vote="up" />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<VoteBadge amount="$1.00" vote="down" pending />);
    expect(animate).toHaveBeenCalledTimes(1);
    rerender(<VoteBadge amount="$1.00" vote="down" />);
    rerender(<VoteBadge amount="$1.00" vote={null} pending />);
    expect(animate).toHaveBeenCalledTimes(1);
  });
});

describe("save pop", () => {
  const bar = (saved: boolean) => (
    <ActionBar like={{ liked: false, count: 0 }} replies={{ count: 0, href: "/x" }} vote={{ amount: "$0.00" }} save={{ saved, onToggle: () => {} }} />
  );

  it("pops when the reader saves; arriving saved or unsaving does not", async () => {
    const { rerender } = renderWithIntl(bar(false));
    rerender(bar(true));
    expect(animate).not.toHaveBeenCalled();
    rerender(bar(false));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(animate).toHaveBeenCalledTimes(1);
  });
});

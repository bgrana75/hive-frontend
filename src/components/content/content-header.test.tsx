// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Button } from "@/components/ui/button";

import { ContentHeader } from "./content-header";

function NothingForThisReader() {
  return null;
}

describe("ContentHeader", () => {
  it("puts the meta and the author's buttons on one centre line, the buttons overhanging it", () => {
    render(<ContentHeader actions={<Button>Edit</Button>}>meta</ContentHeader>);
    const row = document.querySelector('[data-slot="content-header"]');
    expect(row?.className).toContain("items-center");
    const actions = screen.getByRole("button", { name: "Edit" }).parentElement;
    expect(actions?.className).toContain("-my-2");
    expect(actions?.className).toContain("-me-2.5");
  });

  it("an actions slot that renders nothing for this reader is hidden, so it moves nothing", () => {
    render(<ContentHeader actions={<NothingForThisReader />}>meta</ContentHeader>);
    const actions = document.querySelector('[data-slot="content-header"] > div:last-child');
    expect(actions?.childNodes).toHaveLength(0);
    expect(actions?.className).toContain("empty:hidden");
  });
});

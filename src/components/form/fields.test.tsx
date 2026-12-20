// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import { CheckboxField } from "./choice-field";
import { TextField } from "./text-field";
import { TextareaField } from "./textarea-field";

function describedByTexts(element: HTMLElement): string[] {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "");
}

describe("field wrappers", () => {
  it("TextField ties label, hint and error to the input and marks it invalid", () => {
    renderWithIntl(<TextField label="Hive account" hint="Lowercase only." error="Not a valid account." />);
    const input = screen.getByLabelText("Hive account");
    expect(input.tagName).toBe("INPUT");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(describedByTexts(input)).toEqual(["Lowercase only.", "Not a valid account."]);
  });

  it("TextField without hint or error has no description and is valid", () => {
    renderWithIntl(<TextField label="Display name" />);
    const input = screen.getByLabelText("Display name");
    expect(input.hasAttribute("aria-describedby")).toBe(false);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });

  it("TextareaField wires its error the same way", () => {
    renderWithIntl(<TextareaField label="Comment" error="Too long." />);
    const textarea = screen.getByLabelText("Comment");
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(describedByTexts(textarea)).toEqual(["Too long."]);
  });

  it("CheckboxField names the checkbox by its label and describes it by the error", () => {
    renderWithIntl(<CheckboxField label="I agree" error="Required." />);
    const checkbox = screen.getByRole("checkbox", { name: "I agree" });
    expect(checkbox.getAttribute("aria-invalid")).toBe("true");
    expect(describedByTexts(checkbox)).toEqual(["Required."]);
  });
});

// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LEGAL_DOCUMENTS } from "@/config/legal";
import { renderWithIntl } from "@/test/render";

import messages from "../../../messages/en.json";

import { LegalDocument } from "./legal-document";
import { LegalLinks, LegalNote } from "./legal-links";

describe("LegalDocument", () => {
  it.each(LEGAL_DOCUMENTS)("renders the %s: title, effective date, summary and every section in order", (document) => {
    const text = messages.Legal[document];
    const { container } = renderWithIntl(<LegalDocument document={document} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(text.title);
    expect(screen.getByText("Effective December 25, 2026")).toBeTruthy();
    expect(container.querySelector(".hive-content > p")?.textContent).toContain("HiveBR is an independent, experimental app");
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.id)).toEqual(Object.keys(text.sections));
    // Placeholders are filled; no message key or ICU syntax leaks into the page.
    expect(container.textContent).not.toMatch(/[{}]|Legal\.|sections\./);
  });

  it("renders a paragraph per string and a list per group, with the links and the contact account", () => {
    const { container } = renderWithIntl(<LegalDocument document="privacy" />);
    const visitors = screen.getByRole("heading", { name: "If you just read" }).closest("section") as HTMLElement;
    expect(within(visitors).getAllByRole("paragraph")).toHaveLength(1);
    expect(within(visitors).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getAllByRole("link", { name: "Settings → Privacy" })[0].getAttribute("href")).toBe("/settings");
    expect(screen.getByRole("link", { name: "@hivebrapp" }).getAttribute("href")).toBe("/@hivebrapp");
    expect(screen.getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe("/terms");
    expect(container.querySelector("strong")?.textContent).toBe("Wallet login.");
  });

  it("links the terms back to the privacy notice", () => {
    renderWithIntl(<LegalDocument document="terms" />);
    expect(screen.getByRole("link", { name: "Privacy notice" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByText(/not directed to children under 13/)).toBeTruthy();
  });

  it("keeps every section to a heading and a body of paragraphs and one-level lists (the shape the page renders)", () => {
    for (const document of LEGAL_DOCUMENTS) {
      for (const [id, section] of Object.entries(messages.Legal[document].sections)) {
        expect(Object.keys(section), id).toEqual(["heading", "body"]);
        for (const value of Object.values(section.body as Record<string, string | Record<string, unknown>>)) {
          if (typeof value !== "string") for (const item of Object.values(value)) expect(typeof item, id).toBe("string");
        }
      }
    }
  });
});

describe("legal links", () => {
  it("lists both documents under the navigation", () => {
    renderWithIntl(<LegalLinks />);
    const nav = screen.getByRole("navigation", { name: "Legal" });
    expect(within(nav).getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
    expect(within(nav).getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
  });

  it("points Settings and the new-account form to the documents", () => {
    renderWithIntl(
      <>
        <LegalNote message="settingsPrivacy" />
        <LegalNote message="newAccount" />
      </>,
    );
    expect(screen.getAllByRole("link", { name: "Privacy notice" }).map((link) => link.getAttribute("href"))).toEqual(["/privacy", "/privacy"]);
    expect(screen.getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByText(/accounts HiveBR creates/)).toBeTruthy();
  });
});

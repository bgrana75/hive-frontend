// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import { renderWithIntl } from "@/test/render";

import messages from "../../../messages/en.json";
import { RelativeTime } from "./relative-time";

describe("RelativeTime", () => {
  it("renders against the reference on the server, so the HTML is deterministic", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RelativeTime date="2026-12-18T12:00:00.000Z" reference="2026-12-19T12:00:00.000Z" />
      </NextIntlClientProvider>,
    );
    expect(html).toContain("1d ago");
    expect(html).toContain('dateTime="2026-12-18T12:00:00.000Z"');
  });

  it("uses the browser clock once mounted", () => {
    const recent = new Date(Date.now() - 5 * 60_000).toISOString();
    renderWithIntl(<RelativeTime date={recent} reference={recent} />);
    expect(screen.getByText("5m ago")).toBeTruthy();
  });
});

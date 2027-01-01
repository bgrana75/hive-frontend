import { describe, expect, it } from "vitest";

import { blockedSourceOf, createCspReportCounts, createFixedWindowLimiter, documentPathOf, parseCspReport } from "./csp-report";

describe("parseCspReport", () => {
  it("reads the report-uri format, keeping no query and no path of the blocked URL", () => {
    expect(
      parseCspReport({
        "csp-report": {
          "document-uri": "https://hivebr.app/@alice/a-post?token=secret#x",
          "violated-directive": "script-src-elem",
          "effective-directive": "script-src-elem",
          "blocked-uri": "https://evil.example/x.js?user=alice",
          disposition: "report",
        },
      }),
    ).toEqual([{ directive: "script-src-elem", blocked: "https://evil.example", path: "/@alice/a-post", disposition: "report" }]);
  });

  it("reads the Reporting API format and skips other report types", () => {
    expect(
      parseCspReport([
        { type: "csp-violation", body: { documentURL: "https://hivebr.app/", effectiveDirective: "img-src", blockedURL: "data", disposition: "enforce" } },
        { type: "deprecation", body: {} },
      ]),
    ).toEqual([{ directive: "img-src", blocked: "data", path: "/", disposition: "enforce" }]);
  });

  it("refuses anything else", () => {
    for (const body of [null, "x", 3, {}, { "csp-report": "x" }, [{ nope: 1 }]]) expect(parseCspReport(body)).toBeNull();
  });

  it("keeps keywords and reduces URLs to an origin or a scheme", () => {
    expect(blockedSourceOf("inline")).toBe("inline");
    expect(blockedSourceOf("eval")).toBe("eval");
    expect(blockedSourceOf("wss://relay.example/socket")).toBe("wss://relay.example");
    expect(blockedSourceOf("chrome-extension://abcdef/content.js")).toBe("chrome-extension");
    expect(blockedSourceOf("not a url")).toBe("other");
    expect(blockedSourceOf(undefined)).toBe("unknown");
    expect(documentPathOf("https://hivebr.app/search?q=private")).toBe("/search");
    expect(documentPathOf("junk")).toBe("unknown");
  });
});

describe("createFixedWindowLimiter", () => {
  it("allows the limit per key per window, then refuses until the window turns", () => {
    let now = 0;
    const limiter = createFixedWindowLimiter({ limit: 2, windowMs: 1000 }, () => now);
    expect([limiter.hit("a"), limiter.hit("a"), limiter.hit("a"), limiter.hit("b")]).toEqual([true, true, false, true]);
    now = 1000;
    expect(limiter.hit("a")).toBe(true);
  });
});

describe("createCspReportCounts", () => {
  it("counts per directive and blocked source, and the dropped requests", () => {
    const counts = createCspReportCounts();
    const violation = { directive: "script-src-elem", blocked: "inline", path: "/", disposition: "report" as const };
    counts.count(violation);
    counts.count({ ...violation, path: "/snaps" });
    counts.count({ ...violation, directive: "img-src", blocked: "https://x.example" });
    counts.drop();
    expect(counts.stats()).toEqual({ total: 3, dropped: 1, violations: { "script-src-elem inline": 2, "img-src https://x.example": 1 } });
  });
});

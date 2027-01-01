import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import { ALL_DOCUMENT_SCRIPTS, ALL_DOCUMENT_STYLES, DOCUMENT_SCRIPTS } from "@/components/shell/document-scripts";
import { HIVEAUTH_SERVER, PUBLIC_HIVE_NODES } from "@/config/hive-nodes";
import { THREESPEAK_UPLOAD_HOSTS } from "@/config/threespeak";
import { EMBED_FRAME_ORIGINS } from "@/domain/content/embed";
import { IMAGE_PROXY_ORIGIN } from "@/domain/media/media";

import { allowedScriptHashes, contentSecurityPolicy, LIBRARY_STYLE_HASHES, cspHeaderName, CSP_REPORT_PATH, newCspNonce, pagePolicy, scriptHash } from "./content-security-policy";

const directivesOf = (policy: string): Map<string, string[]> =>
  new Map(policy.split("; ").map((directive) => {
    const [name = "", ...values] = directive.split(" ");
    return [name, values];
  }));

describe("contentSecurityPolicy", () => {
  const policy = directivesOf(contentSecurityPolicy({ nonce: "abc123" }));

  it("allows scripts only from our origin, by the request's nonce and by our fixed inline scripts' hashes", () => {
    const scripts = policy.get("script-src") ?? [];
    expect(scripts.slice(0, 2)).toEqual(["'self'", "'nonce-abc123'"]);
    expect(scripts).not.toContain("'strict-dynamic'");
    for (const source of ALL_DOCUMENT_SCRIPTS) expect(scripts).toContain(scriptHash(source));
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(scripts.every((value) => value.startsWith("'"))).toBe(true);
    expect(scripts.at(-1)).toBe("'report-sample'");
  });

  it("adds 'unsafe-eval' only in development (React's debugging needs it there)", () => {
    expect(directivesOf(contentSecurityPolicy({ nonce: "n", development: true })).get("script-src")).toContain("'unsafe-eval'");
  });

  it("adds the static shells' inline scripts by hash, each once", () => {
    const hashes = allowedScriptHashes(['$RC("B:1","S:1")', '$RC("B:1","S:1")', DOCUMENT_SCRIPTS.theme]);
    expect(hashes).toContain(scriptHash('$RC("B:1","S:1")'));
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(hashes).toHaveLength(ALL_DOCUMENT_SCRIPTS.length + 1);
    const scripts = directivesOf(contentSecurityPolicy({ nonce: "n", scriptHashes: hashes })).get("script-src");
    expect(scripts).toContain(scriptHash('$RC("B:1","S:1")'));
  });

  it("knows the hash of the <style> the installed sonner inserts (update LIBRARY_STYLE_HASHES on an upgrade)", () => {
    const bundle = readFileSync(createRequire(import.meta.url).resolve("sonner"), "utf8");
    const start = bundle.indexOf('__insertCSS("');
    const css = JSON.parse(bundle.slice(start + "__insertCSS(".length, bundle.indexOf('");', start) + 1)) as string;
    expect(LIBRARY_STYLE_HASHES).toContain(`'sha256-${createHash("sha256").update(css).digest("base64")}'`);
  });

  it("knows the hash of the <style> of Next.js's built-in client error page (update LIBRARY_STYLE_HASHES on an upgrade)", async () => {
    const { errorThemeCss } = (await import("next/dist/client/components/builtin/error-styles")) as { errorThemeCss: string };
    expect(LIBRARY_STYLE_HASHES).toContain(scriptHash(errorThemeCss));
  });

  it("hashes a script as browsers do: sha256 of its exact text, base64", () => {
    const expected = createHash("sha256").update(DOCUMENT_SCRIPTS.theme).digest("base64");
    expect(scriptHash(DOCUMENT_SCRIPTS.theme)).toBe(`'sha256-${expected}'`);
  });

  it("closes objects, base URLs, framing of our pages and form targets", () => {
    expect(policy.get("object-src")).toEqual(["'none'"]);
    expect(policy.get("base-uri")).toEqual(["'self'"]);
    expect(policy.get("frame-ancestors")).toEqual(["'none'"]);
    expect(policy.get("form-action")).toEqual(["'self'"]);
    expect(policy.get("default-src")).toEqual(["'self'"]);
    expect(policy.get("report-uri")).toEqual([CSP_REPORT_PATH]);
  });

  it("takes every host from the module that owns it", () => {
    const connect = policy.get("connect-src") ?? [];
    for (const node of PUBLIC_HIVE_NODES) expect(connect).toContain(new URL(node).origin);
    expect(connect).toContain(HIVEAUTH_SERVER);
    for (const host of THREESPEAK_UPLOAD_HOSTS) expect(connect).toContain(host);
    expect(policy.get("img-src")).toEqual(["'self'", "data:", "blob:", IMAGE_PROXY_ORIGIN]);
    expect(policy.get("frame-src")).toEqual([...EMBED_FRAME_ORIGINS]);
    expect(policy.get("media-src")?.slice(0, 2)).toEqual(["'self'", "blob:"]);
    expect(policy.get("media-src")?.length).toBeGreaterThan(2);
  });

  it("allows inline style attributes but style elements only by nonce or a library's fixed hash", () => {
    expect(policy.get("style-src")).toEqual(["'self'", "'nonce-abc123'", ...ALL_DOCUMENT_STYLES.map(scriptHash), ...LIBRARY_STYLE_HASHES, "'report-sample'"]);
    expect(policy.get("style-src-attr")).toEqual(["'unsafe-inline'"]);
  });

  it("is one header line: no newlines, no empty directive, no repeated source", () => {
    const text = contentSecurityPolicy({ nonce: "n" });
    expect(text).not.toMatch(/[\r\n]/);
    for (const [name, values] of directivesOf(text)) {
      expect(values.length, name).toBeGreaterThan(0);
      expect(new Set(values).size, name).toBe(values.length);
    }
  });
});

describe("modes and nonces", () => {
  it("names the header each mode sends", () => {
    expect(cspHeaderName("off")).toBeNull();
    expect(cspHeaderName("report-only")).toBe("Content-Security-Policy-Report-Only");
    expect(cspHeaderName("enforce")).toBe("Content-Security-Policy");
  });

  it("gives each page a fresh 128-bit nonce", () => {
    const nonces = new Set(Array.from({ length: 50 }, newCspNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });

  it("builds the page's header, or none when off", () => {
    expect(pagePolicy("off", false)).toBeNull();
    const first = pagePolicy("enforce", false);
    expect(first?.header).toBe("Content-Security-Policy");
    expect(first?.value).toMatch(/'nonce-[A-Za-z0-9+/=]{24}'/);
    expect(first?.value).not.toBe(pagePolicy("enforce", false)?.value);
  });
});

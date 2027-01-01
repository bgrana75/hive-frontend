import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { staticShellScripts, unnoncedInlineScripts } from "./static-shell-scripts";

const SHELL = [
  '<script src="/_next/static/chunks/a.js" async=""></script>',
  '<script type="text/javascript">(function(){theme()})()</script>',
  "<script>$RC(\"B:5\",\"S:5\")</script>",
  '<script nonce="abc">self.__next_f.push([1,"x"])</script>',
  '<script type="application/ld+json">{"@type":"Article"}</script>',
  "<script></script>",
].join("");

let root: string | null = null;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = null;
});

describe("static shell scripts", () => {
  it("keeps inline scripts without a nonce; skips files, nonced, data and empty ones", () => {
    expect(unnoncedInlineScripts(SHELL)).toEqual(["(function(){theme()})()", '$RC("B:5","S:5")']);
  });

  it("reads every shell under the folder, each script once; a missing folder gives none", () => {
    root = mkdtempSync(join(tmpdir(), "shells-"));
    mkdirSync(join(root, "[locale]"));
    writeFileSync(join(root, "[locale].html"), SHELL);
    writeFileSync(join(root, "[locale]", "snaps.html"), `${SHELL}<script>$RC("B:6","S:6")</script>`);
    writeFileSync(join(root, "[locale]", "snaps.rsc"), "<script>ignored()</script>");
    expect(staticShellScripts(root).sort()).toEqual(['$RC("B:5","S:5")', '$RC("B:6","S:6")', "(function(){theme()})()"]);
    expect(staticShellScripts(join(root, "nope"))).toEqual([]);
  });
});

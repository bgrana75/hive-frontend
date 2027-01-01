import { expect, it } from "vitest";

import { renderBody, type RenderVariant } from "@/domain/content/content-renderer";

import { ORDINARY_BODIES, XSS_VECTORS } from "./render-corpus";

const VARIANTS: readonly RenderVariant[] = ["post", "comment", "snap"];

/**
 * Renders the shared corpus in every variant and compares it with ONE stored file (next to the calling tests, src/domain/content/__snapshots__): the Node test and
 * the browser (jsdom) test write and read the same file, so the two sides cannot render differently.
 */
export function renderCorpusMatchesStoredFile(): void {
  it("renders the corpus exactly as the stored file (the same on the server and in the browser)", async () => {
    const rendered = VARIANTS.flatMap((variant) =>
      [...ORDINARY_BODIES, ...XSS_VECTORS].map((body, index) => `=== ${variant} #${index}\n${renderBody(body, { variant })}`),
    ).join("\n\n");
    await expect(rendered).toMatchFileSnapshot("./__snapshots__/render-corpus.html");
  });
}

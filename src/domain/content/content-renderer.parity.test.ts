import { describe } from "vitest";

import { renderCorpusMatchesStoredFile } from "@/test/render-parity";

/** The content renderer on the server (Node): the corpus against the stored file its browser twin also checks. */
describe("content renderer parity: Node", () => {
  renderCorpusMatchesStoredFile();
});

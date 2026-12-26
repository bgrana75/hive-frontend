import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import { routes } from "@/config/routes";

import messages from "../../../messages/pt-BR.json";

import { legalMetadata } from "./legal-metadata";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getLocale: async () => "pt-BR",
  getTranslations: async (namespace: "Legal") => createTranslator({ locale: "pt-BR", messages, namespace }),
}));

describe("legalMetadata", () => {
  it("gives each document its title, description and indexable localised alternates", async () => {
    const privacy = await legalMetadata("privacy");
    expect(privacy.title).toBe("Aviso de privacidade");
    expect(privacy.description).toContain("O que o HiveBR guarda sobre você");
    expect(privacy.robots).toBeUndefined();
    expect(privacy.alternates).toMatchObject({
      canonical: "https://hivebr.app/pt-BR/privacy",
      languages: { en: "https://hivebr.app/privacy", es: "https://hivebr.app/es/privacy", "x-default": "https://hivebr.app/privacy" },
    });
    const terms = await legalMetadata("terms");
    expect(terms.title).toBe("Termos de uso");
    expect(terms.alternates?.canonical).toBe("https://hivebr.app/pt-BR/terms");
  });

  it("has a route per document", () => {
    expect([routes.privacy(), routes.terms()]).toEqual(["/privacy", "/terms"]);
  });
});

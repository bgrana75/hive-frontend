import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE, isLocale, negotiateLocale, pathLocale, requestLocaleOf, withoutLocale } from "./locales";

describe("locales", () => {
  it("knows its locales and nothing else", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(isLocale("pt-BR")).toBe(true);
    expect(isLocale("pt")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });

  it("reads and strips a locale path segment", () => {
    expect(pathLocale("/pt-BR/snaps")).toBe("pt-BR");
    expect(pathLocale("/pt-BR")).toBe("pt-BR");
    expect(pathLocale("/snaps")).toBeNull();
    expect(pathLocale("/@pt-BR")).toBeNull();
    expect(withoutLocale("/pt-BR/@alice/x")).toBe("/@alice/x");
    expect(withoutLocale("/pt-BR")).toBe("/");
    expect(withoutLocale("/en")).toBe("/");
    expect(withoutLocale("/snaps")).toBe("/snaps");
  });

  it("negotiates Accept-Language by quality, exact tag first, then the language", () => {
    expect(negotiateLocale("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt-BR");
    expect(negotiateLocale("pt-PT")).toBe("pt-BR");
    expect(negotiateLocale("pt")).toBe("pt-BR");
    expect(negotiateLocale("en-US,en;q=0.9,pt;q=0.8")).toBe("en");
    expect(negotiateLocale("de-DE,pt;q=0.5,en;q=0.4")).toBe("pt-BR");
    expect(negotiateLocale("en;q=0.2, pt-br;q=0.9")).toBe("pt-BR");
    expect(negotiateLocale("pt;q=0, en;q=0.1")).toBe("en");
    expect(negotiateLocale("*")).toBeNull();
    expect(negotiateLocale("de, fr")).toBeNull();
    expect(negotiateLocale("")).toBeNull();
    expect(negotiateLocale(null)).toBeNull();
  });

  it("gives every Spanish variant the one Spanish, by language, and leaves the others unchanged", () => {
    for (const tag of ["es", "es-ES", "es-VE", "es-MX", "es-AR", "es-419", "es-CO"]) expect(negotiateLocale(tag)).toBe("es");
    expect(negotiateLocale("es-VE,es;q=0.9,en;q=0.8")).toBe("es");
    expect(negotiateLocale("en-US,en;q=0.9,es;q=0.8")).toBe("en");
    expect(negotiateLocale("pt-BR,es;q=0.9")).toBe("pt-BR");
    expect(negotiateLocale("de,es;q=0.3,pt;q=0.2")).toBe("es");
    expect(pathLocale("/es/snaps")).toBe("es");
    expect(pathLocale("/espanol")).toBeNull();
    expect(withoutLocale("/es")).toBe("/");
  });

  it("chooses cookie, then Accept-Language, then English", () => {
    expect(requestLocaleOf("en", "pt-BR")).toBe("en");
    expect(requestLocaleOf("pt-BR", "en")).toBe("pt-BR");
    expect(requestLocaleOf("xx", "pt-BR")).toBe("pt-BR");
    expect(requestLocaleOf(undefined, "de")).toBe("en");
    expect(requestLocaleOf(null, null)).toBe("en");
  });
});
